use crate::captions::types::{
    CaptionError, ClipId, GlossaryEntry, TranslationTone, Word,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

/// Boxed `Send` future used by async pipeline traits without forcing a specific runtime.
pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// Progress callback receiving `(fraction_0_to_1, stage_message)`.
pub type ProgressCallback = Arc<dyn Fn(f32, &str) + Send + Sync>;

/// Cooperative cancellation token shared across async pipeline stages.
#[derive(Debug, Clone, Default)]
pub struct CancellationToken {
    cancelled: Arc<AtomicBool>,
}

impl CancellationToken {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst)
    }

    pub fn check(&self) -> Result<(), CaptionError> {
        if self.is_cancelled() {
            Err(CaptionError::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// Mono 16 kHz PCM audio buffer mapped to timeline seconds.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AudioChunk {
    pub sample_rate: u32,
    pub samples: Vec<f32>,
    /// Timeline offset (seconds) corresponding to `samples[0]`.
    pub timeline_start: f64,
    /// Playback speed factor applied to map source time -> timeline time.
    pub speed: f64,
}

/// Contiguous speech region detected by `Vad`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct SpeechRegion {
    pub start: f64,
    pub end: f64,
}

/// Stage 1: Extracts mono 16 kHz audio from a clip's source range, respecting trims & speed.
pub trait AudioExtractor: Send + Sync {
    fn extract<'a>(
        &'a self,
        clip_id: &'a ClipId,
        source_path: &'a str,
        trim_start: f64,
        trim_end: f64,
        timeline_start: f64,
        speed: f64,
        cancel: &'a CancellationToken,
    ) -> BoxFuture<'a, Result<AudioChunk, CaptionError>>;
}

/// Stage 2: Voice Activity Detection to skip silence/music before ASR.
pub trait Vad: Send + Sync {
    fn detect_speech(&self, audio: &AudioChunk) -> Result<Vec<SpeechRegion>, CaptionError>;
}

/// Stage 3: Speech-to-Text backend returning word-level timestamps.
pub trait AsrBackend: Send + Sync {
    fn transcribe<'a>(
        &'a self,
        audio: &'a AudioChunk,
        regions: &'a [SpeechRegion],
        language: Option<&'a str>,
        cancel: &'a CancellationToken,
        progress: Option<&'a ProgressCallback>,
    ) -> BoxFuture<'a, Result<(String, Vec<Word>), CaptionError>>;
}

/// Single sentence to translate, with optional neighboring context (not returned).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TranslationItem {
    pub sentence_id: u64,
    pub text: String,
    pub prev_context: Option<String>,
    pub next_context: Option<String>,
}

/// Batch translation request sent to a `Translator`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TranslationRequest {
    pub source_language: String,
    pub target_language: String,
    pub items: Vec<TranslationItem>,
    pub glossary: Vec<GlossaryEntry>,
    pub tone: TranslationTone,
    pub strict_retry: bool,
}

/// Result returned by a `Translator` (JSON-keyed by `sentence_id`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TranslationBatchInput {
    pub translations: HashMap<u64, String>,
}

/// Stage 5: Sentence-level translator returning JSON keyed by `sentence_id`.
pub trait Translator: Send + Sync {
    fn translate_batch<'a>(
        &'a self,
        req: &'a TranslationRequest,
        cancel: &'a CancellationToken,
    ) -> BoxFuture<'a, Result<TranslationBatchInput, CaptionError>>;
}

// ---------------------------------------------------------------------------
// Default / Mock Implementations
// ---------------------------------------------------------------------------

/// Energy-based VAD implementation that filters out low-energy silence.
#[derive(Debug, Clone)]
pub struct EnergyVad {
    pub rms_threshold: f32,
    pub min_speech_sec: f64,
    pub merge_gap_sec: f64,
}

impl Default for EnergyVad {
    fn default() -> Self {
        Self {
            rms_threshold: 0.015,
            min_speech_sec: 0.2,
            merge_gap_sec: 0.35,
        }
    }
}

impl Vad for EnergyVad {
    fn detect_speech(&self, audio: &AudioChunk) -> Result<Vec<SpeechRegion>, CaptionError> {
        if audio.samples.is_empty() || audio.sample_rate == 0 {
            return Ok(Vec::new());
        }
        let window_samples = ((audio.sample_rate as f64) * 0.05).max(1.0) as usize;
        let speed = if audio.speed > 0.0 { audio.speed } else { 1.0 };
        let mut raw_regions: Vec<SpeechRegion> = Vec::new();
        let mut active_start: Option<f64> = None;

        for (idx, chunk) in audio.samples.chunks(window_samples).enumerate() {
            let rms = (chunk.iter().map(|s| s * s).sum::<f32>() / chunk.len() as f32).sqrt();
            let t0 = audio.timeline_start + ((idx * window_samples) as f64 / audio.sample_rate as f64) / speed;
            let t1 = audio.timeline_start
                + (((idx * window_samples + chunk.len()) as f64) / audio.sample_rate as f64) / speed;
            if rms >= self.rms_threshold {
                if active_start.is_none() {
                    active_start = Some(t0);
                }
            } else if let Some(s) = active_start.take() {
                if t0 - s >= self.min_speech_sec {
                    raw_regions.push(SpeechRegion { start: s, end: t0 });
                }
            }
            if idx + 1 == audio.samples.chunks(window_samples).len() {
                if let Some(s) = active_start.take() {
                    if t1 - s >= self.min_speech_sec {
                        raw_regions.push(SpeechRegion { start: s, end: t1 });
                    }
                }
            }
        }

        // Merge regions separated by small gaps.
        let mut merged: Vec<SpeechRegion> = Vec::new();
        for reg in raw_regions {
            if let Some(last) = merged.last_mut() {
                if reg.start - last.end <= self.merge_gap_sec {
                    last.end = last.end.max(reg.end);
                    continue;
                }
            }
            merged.push(reg);
        }
        Ok(merged)
    }
}

/// Deterministic mock `AudioExtractor` for tests and offline previews.
#[derive(Debug, Clone, Default)]
pub struct MockAudioExtractor {
    pub sample_rate: u32,
    pub duration_sec: f64,
}

impl AudioExtractor for MockAudioExtractor {
    fn extract<'a>(
        &'a self,
        _clip_id: &'a ClipId,
        _source_path: &'a str,
        trim_start: f64,
        trim_end: f64,
        timeline_start: f64,
        speed: f64,
        cancel: &'a CancellationToken,
    ) -> BoxFuture<'a, Result<AudioChunk, CaptionError>> {
        Box::pin(async move {
            cancel.check()?;
            let sr = if self.sample_rate > 0 { self.sample_rate } else { 16_000 };
            let dur = (trim_end - trim_start).max(0.0).min(self.duration_sec.max(1.0));
            let count = (dur * sr as f64) as usize;
            let samples = vec![0.1_f32; count];
            Ok(AudioChunk {
                sample_rate: sr,
                samples,
                timeline_start,
                speed: if speed > 0.0 { speed } else { 1.0 },
            })
        })
    }
}

/// Local Whisper CLI / whisper-rs seam with chunked boundary deduplication.
#[derive(Debug, Clone)]
pub struct LocalWhisperAsr {
    pub chunk_duration_sec: f64,
    pub overlap_sec: f64,
}

impl Default for LocalWhisperAsr {
    fn default() -> Self {
        Self {
            chunk_duration_sec: 30.0,
            overlap_sec: 2.0,
        }
    }
}

/// Merges overlapping chunk word lists by deduplicating words inside the overlap window.
pub fn merge_chunk_words(chunks: &[Vec<Word>], overlap_sec: f64) -> Vec<Word> {
    let mut merged: Vec<Word> = Vec::new();
    for chunk in chunks {
        for w in chunk {
            let is_dup = merged.last().is_some_and(|prev| {
                prev.text.eq_ignore_ascii_case(&w.text)
                    && (w.start - prev.start).abs() <= overlap_sec.max(0.25)
            });
            if !is_dup {
                merged.push(w.clone());
            }
        }
    }
    merged
}

impl AsrBackend for LocalWhisperAsr {
    fn transcribe<'a>(
        &'a self,
        _audio: &'a AudioChunk,
        regions: &'a [SpeechRegion],
        language: Option<&'a str>,
        cancel: &'a CancellationToken,
        progress: Option<&'a ProgressCallback>,
    ) -> BoxFuture<'a, Result<(String, Vec<Word>), CaptionError>> {
        Box::pin(async move {
            cancel.check()?;
            if regions.is_empty() {
                return Err(CaptionError::NoSpeechDetected);
            }
            if let Some(cb) = progress {
                cb(1.0, "Whisper ASR seam ready (connect whisper-rs or whisper-cli)");
            }
            Ok((language.unwrap_or("en").to_string(), Vec::new()))
        })
    }
}

/// Deterministic mock `AsrBackend` for offline tests.
#[derive(Debug, Clone)]
pub struct MockAsrBackend {
    pub detected_language: String,
    pub words: Vec<Word>,
}

impl AsrBackend for MockAsrBackend {
    fn transcribe<'a>(
        &'a self,
        _audio: &'a AudioChunk,
        regions: &'a [SpeechRegion],
        language: Option<&'a str>,
        cancel: &'a CancellationToken,
        progress: Option<&'a ProgressCallback>,
    ) -> BoxFuture<'a, Result<(String, Vec<Word>), CaptionError>> {
        Box::pin(async move {
            cancel.check()?;
            if regions.is_empty() || self.words.is_empty() {
                return Err(CaptionError::NoSpeechDetected);
            }
            if let Some(cb) = progress {
                cb(1.0, "Mock ASR complete");
            }
            Ok((
                language.unwrap_or(&self.detected_language).to_string(),
                self.words.clone(),
            ))
        })
    }
}

/// Stub translator that echoes source text (useful as an offline fallback).
#[derive(Debug, Clone, Default)]
pub struct StubTranslator;

impl Translator for StubTranslator {
    fn translate_batch<'a>(
        &'a self,
        req: &'a TranslationRequest,
        cancel: &'a CancellationToken,
    ) -> BoxFuture<'a, Result<TranslationBatchInput, CaptionError>> {
        Box::pin(async move {
            cancel.check()?;
            let translations = req
                .items
                .iter()
                .map(|it| (it.sentence_id, it.text.clone()))
                .collect();
            Ok(TranslationBatchInput { translations })
        })
    }
}

/// Mock translator keyed by `(language, sentence_id)` for deterministic tests.
#[derive(Debug, Clone, Default)]
pub struct MockTranslator {
    pub map: HashMap<(String, u64), String>,
    /// Optional simulated bad output on first attempt to test retry/repair.
    pub drop_ids_once: HashSet<u64>,
}

impl Translator for MockTranslator {
    fn translate_batch<'a>(
        &'a self,
        req: &'a TranslationRequest,
        cancel: &'a CancellationToken,
    ) -> BoxFuture<'a, Result<TranslationBatchInput, CaptionError>> {
        Box::pin(async move {
            cancel.check()?;
            let mut translations = HashMap::new();
            for item in &req.items {
                if !req.strict_retry && self.drop_ids_once.contains(&item.sentence_id) {
                    continue;
                }
                let val = self
                    .map
                    .get(&(req.target_language.clone(), item.sentence_id))
                    .cloned()
                    .unwrap_or_else(|| format!("[{}] {}", req.target_language, item.text));
                translations.insert(item.sentence_id, val);
            }
            Ok(TranslationBatchInput { translations })
        })
    }
}

/// Validates and repairs translator JSON output, retrying once with a stricter
/// prompt on missing/empty/bad-ratio outputs and falling back to flagged source text.
pub struct StrictJsonTranslator<T: Translator> {
    pub inner: T,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedTranslationLine {
    pub sentence_id: u64,
    pub text: String,
    pub flagged: bool,
}

impl<T: Translator> StrictJsonTranslator<T> {
    pub fn new(inner: T) -> Self {
        Self { inner }
    }

    pub fn validate_batch(
        items: &[TranslationItem],
        output: &TranslationBatchInput,
        target_language: &str,
    ) -> Result<(), String> {
        let expected_ids: HashSet<u64> = items.iter().map(|i| i.sentence_id).collect();
        for id in output.translations.keys() {
            if !expected_ids.contains(id) {
                return Err(format!("Unexpected sentence_id {id} in translator output"));
            }
        }
        let max_ratio = if target_language.starts_with("ja")
            || target_language.starts_with("zh")
            || target_language.starts_with("ko")
        {
            4.5
        } else {
            3.5
        };
        for item in items {
            let Some(translated) = output.translations.get(&item.sentence_id) else {
                return Err(format!("Missing sentence_id {}", item.sentence_id));
            };
            let trimmed = translated.trim();
            if trimmed.is_empty() {
                return Err(format!("Empty translation for sentence_id {}", item.sentence_id));
            }
            let src_len = item.text.chars().count().max(1) as f64;
            let dst_len = trimmed.chars().count().max(1) as f64;
            let ratio = dst_len / src_len;
            if ratio > max_ratio || ratio < 0.12 {
                return Err(format!(
                    "Length ratio {ratio:.2} out of bounds for sentence_id {}",
                    item.sentence_id
                ));
            }
        }
        Ok(())
    }

    pub async fn translate_with_repair(
        &self,
        req: &TranslationRequest,
        cancel: &CancellationToken,
    ) -> Result<Vec<ValidatedTranslationLine>, CaptionError> {
        let first = self.inner.translate_batch(req, cancel).await;
        let first_ok = match &first {
            Ok(out) => Self::validate_batch(&req.items, out, &req.target_language).is_ok(),
            Err(_) => false,
        };

        let chosen = if first_ok {
            first.unwrap()
        } else {
            let mut retry_req = req.clone();
            retry_req.strict_retry = true;
            match self.inner.translate_batch(&retry_req, cancel).await {
                Ok(out) => out,
                Err(_) => TranslationBatchInput {
                    translations: HashMap::new(),
                },
            }
        };

        let lines = req
            .items
            .iter()
            .map(|item| {
                let candidate = chosen
                    .translations
                    .get(&item.sentence_id)
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                match candidate {
                    Some(mut text) => {
                        for g in &req.glossary {
                            if !g.source.is_empty() && item.text.contains(&g.source) && !text.contains(&g.target) {
                                text = text.replace(&g.source, &g.target);
                            }
                        }
                        ValidatedTranslationLine {
                            sentence_id: item.sentence_id,
                            text,
                            flagged: false,
                        }
                    }
                    None => ValidatedTranslationLine {
                        sentence_id: item.sentence_id,
                        text: item.text.clone(),
                        flagged: true,
                    },
                }
            })
            .collect();

        Ok(lines)
    }
}
