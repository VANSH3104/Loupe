use crate::decode::find_ffmpeg_path;
use crate::probe::probe_file;
use crate::qc::parse_detect_ranges;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TranscriptWord {
    pub text: String,
    pub start: f64,
    pub end: f64,
    pub confidence: f64,
    pub is_filler: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CaptionCue {
    pub id: String,
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub words: Vec<TranscriptWord>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TranscriptResult {
    pub language: String,
    pub duration: f64,
    pub words: Vec<TranscriptWord>,
    pub cues: Vec<CaptionCue>,
    pub backend: String,
    pub warning: Option<String>,
}

/// RAII guard that removes temporary files when dropped.
struct TempFilesGuard {
    paths: Vec<PathBuf>,
}

impl TempFilesGuard {
    fn new() -> Self {
        Self { paths: Vec::new() }
    }

    fn track(&mut self, path: PathBuf) {
        self.paths.push(path);
    }
}

impl Drop for TempFilesGuard {
    fn drop(&mut self) {
        for path in &self.paths {
            let _ = fs::remove_file(path);
        }
    }
}

/// Returns `true` if a single normalized word is a common speech filler.
pub fn is_filler_word(word: &str) -> bool {
    let trimmed = word.trim();
    let normalized: String = trimmed
        .trim_matches(|c: char| !c.is_alphanumeric() && !c.is_whitespace())
        .to_lowercase();

    if normalized.is_empty() {
        return false;
    }

    matches!(
        normalized.as_str(),
        "um" | "uh" | "er" | "ah" | "like" | "you know" | "basically" | "actually" | "literally"
    )
}

/// Groups word-level transcript tokens into timed caption cues bounded by
/// `max_words_per_cue` and `max_gap_sec`.
pub fn group_words_into_cues(
    words: &[TranscriptWord],
    max_words_per_cue: usize,
    max_gap_sec: f64,
) -> Vec<CaptionCue> {
    if words.is_empty() {
        return Vec::new();
    }

    let max_words = max_words_per_cue.max(1);
    let max_gap = max_gap_sec.max(0.0);
    let mut cues = Vec::new();
    let mut current: Vec<TranscriptWord> = Vec::new();

    for word in words {
        let cleaned = word.text.trim();
        if cleaned.is_empty() {
            continue;
        }

        let should_flush = if let Some(prev) = current.last() {
            current.len() >= max_words || (word.start - prev.end) > max_gap
        } else {
            false
        };

        if should_flush {
            cues.push(build_cue_from_words(cues.len() + 1, &current));
            current.clear();
        }

        let mut normalized_word = word.clone();
        normalized_word.text = cleaned.to_string();
        current.push(normalized_word);
    }

    if !current.is_empty() {
        cues.push(build_cue_from_words(cues.len() + 1, &current));
    }

    cues
}

fn build_cue_from_words(index: usize, words: &[TranscriptWord]) -> CaptionCue {
    let start = words.first().map(|w| w.start).unwrap_or(0.0).max(0.0);
    let end = words.last().map(|w| w.end).unwrap_or(start).max(start);
    let text = words
        .iter()
        .map(|w| w.text.trim())
        .filter(|t| !t.is_empty())
        .collect::<Vec<_>>()
        .join(" ");

    CaptionCue {
        id: format!("cue_{}", index),
        start,
        end,
        text,
        words: words.to_vec(),
    }
}

struct AssStyleSpec {
    name: &'static str,
    font_name: &'static str,
    font_size: u32,
    primary_colour: &'static str,
    secondary_colour: &'static str,
    outline_colour: &'static str,
    back_colour: &'static str,
    bold: i32,
    border_style: u32,
    outline: u32,
    shadow: u32,
    alignment: u32,
    margin_l: u32,
    margin_r: u32,
    margin_v: u32,
}

fn ass_style_spec(style: &str, width: u32, height: u32) -> AssStyleSpec {
    let base_size = ((height as f64) * 0.045).round().max(18.0) as u32;
    let margin_h = ((width as f64) * 0.05).round().max(20.0) as u32;
    let margin_v = ((height as f64) * 0.06).round().max(24.0) as u32;

    match style {
        "bold-pop" => AssStyleSpec {
            name: "BoldPop",
            font_name: "Arial Black",
            font_size: ((height as f64) * 0.055).round().max(22.0) as u32,
            primary_colour: "&H00FFFFFF",
            secondary_colour: "&H0000D4FF",
            outline_colour: "&H00000000",
            back_colour: "&H64000000",
            bold: -1,
            border_style: 1,
            outline: 4,
            shadow: 2,
            alignment: 2,
            margin_l: margin_h,
            margin_r: margin_h,
            margin_v: ((height as f64) * 0.08).round().max(28.0) as u32,
        },
        "karaoke" => AssStyleSpec {
            name: "Karaoke",
            font_name: "Arial",
            font_size: ((height as f64) * 0.052).round().max(20.0) as u32,
            primary_colour: "&H0000D4FF",
            secondary_colour: "&H00FFFFFF",
            outline_colour: "&H00000000",
            back_colour: "&H64000000",
            bold: -1,
            border_style: 1,
            outline: 3,
            shadow: 1,
            alignment: 2,
            margin_l: margin_h,
            margin_r: margin_h,
            margin_v: ((height as f64) * 0.08).round().max(28.0) as u32,
        },
        "boxed" => AssStyleSpec {
            name: "Boxed",
            font_name: "Arial",
            font_size: base_size,
            primary_colour: "&H00FFFFFF",
            secondary_colour: "&H00FFFFFF",
            outline_colour: "&H80000000",
            back_colour: "&H80000000",
            bold: 0,
            border_style: 3,
            outline: 8,
            shadow: 0,
            alignment: 2,
            margin_l: margin_h,
            margin_r: margin_h,
            margin_v,
        },
        "lower-third" => AssStyleSpec {
            name: "LowerThird",
            font_name: "Arial",
            font_size: ((height as f64) * 0.038).round().max(16.0) as u32,
            primary_colour: "&H00FFFFFF",
            secondary_colour: "&H00FFFFFF",
            outline_colour: "&H99141414",
            back_colour: "&H99141414",
            bold: -1,
            border_style: 3,
            outline: 10,
            shadow: 0,
            alignment: 1,
            margin_l: ((width as f64) * 0.06).round().max(24.0) as u32,
            margin_r: margin_h,
            margin_v: ((height as f64) * 0.07).round().max(24.0) as u32,
        },
        _ => AssStyleSpec {
            name: "Clean",
            font_name: "Arial",
            font_size: base_size,
            primary_colour: "&H00FFFFFF",
            secondary_colour: "&H00FFFFFF",
            outline_colour: "&H00000000",
            back_colour: "&H64000000",
            bold: 0,
            border_style: 1,
            outline: 2,
            shadow: 1,
            alignment: 2,
            margin_l: margin_h,
            margin_r: margin_h,
            margin_v,
        },
    }
}

fn format_ass_timestamp(seconds: f64) -> String {
    let clamped = if seconds.is_finite() && seconds > 0.0 {
        seconds
    } else {
        0.0
    };
    let total_cs = (clamped * 100.0).round() as u64;
    let cs = total_cs % 100;
    let total_sec = total_cs / 100;
    let sec = total_sec % 60;
    let total_min = total_sec / 60;
    let min = total_min % 60;
    let hours = total_min / 60;
    format!("{}:{:02}:{:02}.{:02}", hours, min, sec, cs)
}

fn escape_ass_text(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('{', "\\{")
        .replace('}', "\\}")
        .replace('\r', "")
        .replace('\n', "\\N")
}

/// Builds an Advanced SubStation Alpha (`.ass`) subtitle document from caption cues.
/// Supported styles: `"clean"`, `"bold-pop"`, `"karaoke"`, `"boxed"`, `"lower-third"`.
pub fn build_ass_subtitles(cues: &[CaptionCue], style: &str, width: u32, height: u32) -> String {
    let res_x = if width == 0 { 1920 } else { width };
    let res_y = if height == 0 { 1080 } else { height };
    let spec = ass_style_spec(style, res_x, res_y);

    let mut out = String::new();
    out.push_str("[Script Info]\n");
    out.push_str("Title: Loupe Studio Captions\n");
    out.push_str("ScriptType: v4.00+\n");
    out.push_str(&format!("PlayResX: {}\n", res_x));
    out.push_str(&format!("PlayResY: {}\n", res_y));
    out.push_str("WrapStyle: 0\n");
    out.push_str("ScaledBorderAndShadow: yes\n\n");

    out.push_str("[V4+ Styles]\n");
    out.push_str("Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n");
    out.push_str(&format!(
        "Style: {},{},{},{},{},{},{},{},0,0,0,100,100,0,0,{},{},{},{},{},{},{},1\n\n",
        spec.name,
        spec.font_name,
        spec.font_size,
        spec.primary_colour,
        spec.secondary_colour,
        spec.outline_colour,
        spec.back_colour,
        spec.bold,
        spec.border_style,
        spec.outline,
        spec.shadow,
        spec.alignment,
        spec.margin_l,
        spec.margin_r,
        spec.margin_v,
    ));

    out.push_str("[Events]\n");
    out.push_str(
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n",
    );

    for cue in cues {
        let start = format_ass_timestamp(cue.start);
        let end = format_ass_timestamp(cue.end.max(cue.start));
        let line_text = if style == "karaoke" {
            if cue.words.is_empty() {
                let dur_cs = ((cue.end - cue.start).max(0.01) * 100.0).round() as u32;
                format!("{{\\k{}}}{}", dur_cs.max(1), escape_ass_text(cue.text.trim()))
            } else {
                cue.words
                    .iter()
                    .filter(|w| !w.text.trim().is_empty())
                    .map(|w| {
                        let dur_cs = ((w.end - w.start).max(0.01) * 100.0).round() as u32;
                        format!("{{\\k{}}}{}", dur_cs.max(1), escape_ass_text(w.text.trim()))
                    })
                    .collect::<Vec<_>>()
                    .join(" ")
            }
        } else {
            escape_ass_text(cue.text.trim())
        };

        out.push_str(&format!(
            "Dialogue: 0,{},{},{},,0,0,0,,{}\n",
            start, end, spec.name, line_text
        ));
    }

    out
}

fn find_executable_on_path(names: &[&str]) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        for name in names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
            #[cfg(windows)]
            {
                let exe_candidate = dir.join(format!("{}.exe", name));
                if exe_candidate.is_file() {
                    return Some(exe_candidate);
                }
            }
        }
    }
    None
}

fn parse_whisper_timestamp(ts: &str) -> Option<f64> {
    let normalized = ts.trim().replace(',', ".");
    let parts: Vec<&str> = normalized.split(':').collect();
    if parts.len() != 3 {
        return None;
    }
    let hours: f64 = parts[0].parse().ok()?;
    let mins: f64 = parts[1].parse().ok()?;
    let secs: f64 = parts[2].parse().ok()?;
    let total = hours * 3600.0 + mins * 60.0 + secs;
    if total.is_finite() {
        Some(total)
    } else {
        None
    }
}

fn split_segment_words_evenly(
    text: &str,
    seg_start: f64,
    seg_end: f64,
    confidence: f64,
) -> Vec<TranscriptWord> {
    let tokens: Vec<&str> = text.split_whitespace().collect();
    if tokens.is_empty() {
        return Vec::new();
    }
    let dur = (seg_end - seg_start).max(0.05);
    let step = dur / tokens.len() as f64;
    tokens
        .into_iter()
        .enumerate()
        .map(|(i, tok)| {
            let start = seg_start + (i as f64) * step;
            let end = seg_start + ((i + 1) as f64) * step;
            TranscriptWord {
                text: tok.to_string(),
                start,
                end,
                confidence,
                is_filler: is_filler_word(tok),
            }
        })
        .collect()
}

fn is_whisper_special_token(text: &str) -> bool {
    let trimmed = text.trim();
    trimmed.is_empty() || (trimmed.starts_with('[') && trimmed.ends_with(']'))
}

/// Parses Whisper JSON output (supporting both `whisper.cpp` `transcription` format
/// and OpenAI `whisper` `segments` format) into a `TranscriptResult`.
pub fn parse_whisper_json(
    json_str: &str,
    default_language: &str,
    duration: f64,
) -> Result<TranscriptResult, String> {
    let root: Value =
        serde_json::from_str(json_str).map_err(|e| format!("Invalid Whisper JSON: {}", e))?;

    let language = root
        .get("language")
        .and_then(|v| v.as_str())
        .or_else(|| {
            root.get("result")
                .and_then(|r| r.get("language"))
                .and_then(|v| v.as_str())
        })
        .unwrap_or(default_language)
        .to_string();

    let mut words: Vec<TranscriptWord> = Vec::new();

    if let Some(segments) = root.get("segments").and_then(|v| v.as_array()) {
        for seg in segments {
            let seg_start = seg.get("start").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let seg_end = seg
                .get("end")
                .and_then(|v| v.as_f64())
                .unwrap_or(seg_start);

            if let Some(seg_words) = seg.get("words").and_then(|v| v.as_array()) {
                for w in seg_words {
                    let text = w
                        .get("word")
                        .or_else(|| w.get("text"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim();
                    if text.is_empty() {
                        continue;
                    }
                    let start = w.get("start").and_then(|v| v.as_f64()).unwrap_or(seg_start);
                    let end = w.get("end").and_then(|v| v.as_f64()).unwrap_or(start);
                    let confidence = w
                        .get("probability")
                        .or_else(|| w.get("confidence"))
                        .and_then(|v| v.as_f64())
                        .unwrap_or(1.0);
                    words.push(TranscriptWord {
                        text: text.to_string(),
                        start,
                        end: end.max(start),
                        confidence,
                        is_filler: is_filler_word(text),
                    });
                }
            } else if let Some(text) = seg.get("text").and_then(|v| v.as_str()) {
                words.extend(split_segment_words_evenly(text, seg_start, seg_end, 1.0));
            }
        }
    } else if let Some(transcription) = root.get("transcription").and_then(|v| v.as_array()) {
        for item in transcription {
            let seg_start = item
                .get("offsets")
                .and_then(|o| o.get("from"))
                .and_then(|v| v.as_f64())
                .map(|ms| ms / 1000.0)
                .or_else(|| {
                    item.get("timestamps")
                        .and_then(|t| t.get("from"))
                        .and_then(|v| v.as_str())
                        .and_then(parse_whisper_timestamp)
                })
                .unwrap_or(0.0);
            let seg_end = item
                .get("offsets")
                .and_then(|o| o.get("to"))
                .and_then(|v| v.as_f64())
                .map(|ms| ms / 1000.0)
                .or_else(|| {
                    item.get("timestamps")
                        .and_then(|t| t.get("to"))
                        .and_then(|v| v.as_str())
                        .and_then(parse_whisper_timestamp)
                })
                .unwrap_or(seg_start);

            if let Some(tokens) = item.get("tokens").and_then(|v| v.as_array()) {
                let mut seg_words: Vec<TranscriptWord> = Vec::new();
                for tok in tokens {
                    let raw = tok.get("text").and_then(|v| v.as_str()).unwrap_or("");
                    if is_whisper_special_token(raw) {
                        continue;
                    }
                    let t_start = tok
                        .get("offsets")
                        .and_then(|o| o.get("from"))
                        .and_then(|v| v.as_f64())
                        .map(|ms| ms / 1000.0)
                        .unwrap_or(seg_start);
                    let t_end = tok
                        .get("offsets")
                        .and_then(|o| o.get("to"))
                        .and_then(|v| v.as_f64())
                        .map(|ms| ms / 1000.0)
                        .unwrap_or(t_start);
                    let prob = tok.get("p").and_then(|v| v.as_f64()).unwrap_or(1.0);
                    let starts_new_word = raw.starts_with(char::is_whitespace) || seg_words.is_empty();
                    let piece = raw.trim();
                    if piece.is_empty() {
                        continue;
                    }

                    if starts_new_word {
                        seg_words.push(TranscriptWord {
                            text: piece.to_string(),
                            start: t_start,
                            end: t_end.max(t_start),
                            confidence: prob,
                            is_filler: is_filler_word(piece),
                        });
                    } else if let Some(last) = seg_words.last_mut() {
                        last.text.push_str(piece);
                        last.end = last.end.max(t_end);
                        last.confidence = (last.confidence + prob) * 0.5;
                        last.is_filler = is_filler_word(&last.text);
                    }
                }
                words.extend(seg_words);
            } else if let Some(text) = item.get("text").and_then(|v| v.as_str()) {
                words.extend(split_segment_words_evenly(text, seg_start, seg_end, 1.0));
            }
        }
    } else {
        return Err("Whisper JSON missing 'segments' or 'transcription' array".to_string());
    }

    let computed_duration = if duration > 0.0 {
        duration
    } else {
        words.last().map(|w| w.end).unwrap_or(0.0)
    };
    let cues = group_words_into_cues(&words, 7, 0.8);

    Ok(TranscriptResult {
        language,
        duration: computed_duration,
        words,
        cues,
        backend: "whisper-cli".to_string(),
        warning: None,
    })
}

fn speech_segments_from_silences(
    ffmpeg: &Path,
    wav_path: &Path,
    duration: f64,
    language: &str,
    warning_msg: String,
) -> Result<TranscriptResult, String> {
    let output = Command::new(ffmpeg)
        .arg("-hide_banner")
        .arg("-nostats")
        .arg("-i")
        .arg(wav_path)
        .arg("-af")
        .arg("silencedetect=n=-35dB:d=0.4")
        .arg("-f")
        .arg("null")
        .arg("-")
        .output()
        .map_err(|e| format!("Failed to run FFmpeg silencedetect: {}", e))?;

    let stderr = String::from_utf8_lossy(&output.stderr);
    let silences = parse_detect_ranges(&stderr, "silence");

    let mut speech_intervals: Vec<(f64, f64)> = Vec::new();
    let mut cursor = 0.0_f64;

    for silence in &silences {
        let seg_end = silence.start.min(duration);
        if seg_end - cursor >= 0.15 {
            speech_intervals.push((cursor, seg_end));
        }
        cursor = cursor.max(silence.end);
    }

    if duration - cursor >= 0.15 {
        speech_intervals.push((cursor, duration));
    } else if speech_intervals.is_empty() && silences.is_empty() && duration > 0.0 {
        speech_intervals.push((0.0, duration));
    }

    let cues = speech_intervals
        .into_iter()
        .enumerate()
        .map(|(idx, (start, end))| CaptionCue {
            id: format!("cue_{}", idx + 1),
            start,
            end,
            text: format!("[Speech {:.1}s - {:.1}s]", start, end),
            words: Vec::new(),
        })
        .collect();

    Ok(TranscriptResult {
        language: language.to_string(),
        duration,
        words: Vec::new(),
        cues,
        backend: "speech-segments-fallback".to_string(),
        warning: Some(warning_msg),
    })
}

/// Transcribes a media file by extracting 16kHz mono WAV via FFmpeg and invoking
/// `whisper-cli` / `whisper` if available on `PATH`, falling back to FFmpeg
/// `silencedetect` speech segments when no local Whisper CLI is installed.
pub fn transcribe_media_file(
    file_path: &str,
    language: Option<&str>,
) -> Result<TranscriptResult, String> {
    if !Path::new(file_path).exists() {
        return Err(format!("Media file not found: {}", file_path));
    }

    let duration = probe_file(file_path).map(|m| m.duration).unwrap_or(0.0);
    let ffmpeg = find_ffmpeg_path().ok_or_else(|| {
        "FFmpeg executable not found on host. Install FFmpeg (e.g. brew install ffmpeg) or set FFMPEG_PATH."
            .to_string()
    })?;

    let unique_id = format!(
        "{}_{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    );
    let temp_dir = std::env::temp_dir();
    let wav_path = temp_dir.join(format!("loupe_caption_{}.wav", unique_id));

    let mut guard = TempFilesGuard::new();
    guard.track(wav_path.clone());

    let wav_output = Command::new(&ffmpeg)
        .arg("-hide_banner")
        .arg("-nostats")
        .arg("-y")
        .arg("-i")
        .arg(file_path)
        .arg("-vn")
        .arg("-ac")
        .arg("1")
        .arg("-ar")
        .arg("16000")
        .arg("-c:a")
        .arg("pcm_s16le")
        .arg(&wav_path)
        .output()
        .map_err(|e| format!("Failed to extract 16kHz mono WAV with FFmpeg: {}", e))?;

    if !wav_output.status.success() {
        let stderr = String::from_utf8_lossy(&wav_output.stderr);
        return Err(format!("FFmpeg WAV extraction failed: {}", stderr));
    }

    let lang = language
        .map(str::trim)
        .filter(|l| !l.is_empty() && *l != "auto")
        .unwrap_or("en");

    if let Some(whisper_cli) = find_executable_on_path(&["whisper-cli"]) {
        let out_prefix = temp_dir.join(format!("loupe_whisper_{}", unique_id));
        let json_path = temp_dir.join(format!("loupe_whisper_{}.json", unique_id));
        guard.track(json_path.clone());

        let mut cmd = Command::new(&whisper_cli);
        cmd.arg("-f")
            .arg(&wav_path)
            .arg("-oj")
            .arg("-ojf")
            .arg("-of")
            .arg(&out_prefix)
            .arg("-l")
            .arg(lang);

        if let Ok(model_path) = std::env::var("WHISPER_MODEL_PATH") {
            if !model_path.trim().is_empty() {
                cmd.arg("-m").arg(model_path);
            }
        }

        if let Ok(out) = cmd.output() {
            if out.status.success() && json_path.exists() {
                let json_str = fs::read_to_string(&json_path)
                    .map_err(|e| format!("Failed to read Whisper JSON output: {}", e))?;
                return parse_whisper_json(&json_str, lang, duration);
            }
        }
    } else if let Some(whisper_py) = find_executable_on_path(&["whisper"]) {
        let json_path = temp_dir.join(format!("loupe_caption_{}.json", unique_id));
        guard.track(json_path.clone());

        let mut cmd = Command::new(&whisper_py);
        cmd.arg(&wav_path)
            .arg("--output_format")
            .arg("json")
            .arg("--word_timestamps")
            .arg("True")
            .arg("--output_dir")
            .arg(&temp_dir);

        if let Some(explicit_lang) = language.map(str::trim).filter(|l| !l.is_empty() && *l != "auto")
        {
            cmd.arg("--language").arg(explicit_lang);
        }

        if let Ok(out) = cmd.output() {
            if out.status.success() && json_path.exists() {
                let json_str = fs::read_to_string(&json_path)
                    .map_err(|e| format!("Failed to read Whisper JSON output: {}", e))?;
                return parse_whisper_json(&json_str, lang, duration);
            }
        }
    }

    speech_segments_from_silences(
        &ffmpeg,
        &wav_path,
        duration,
        lang,
        "Whisper CLI (whisper-cli or whisper) was not found on PATH. Generated speech-segment placeholders via FFmpeg silencedetect.".to_string(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_filler_word() {
        assert!(is_filler_word("um"));
        assert!(is_filler_word("UM,"));
        assert!(is_filler_word("\"uh\""));
        assert!(is_filler_word("er..."));
        assert!(is_filler_word("Ah!"));
        assert!(is_filler_word("like"));
        assert!(is_filler_word("basically"));
        assert!(is_filler_word("Actually?"));
        assert!(is_filler_word("literally"));

        assert!(!is_filler_word("hello"));
        assert!(!is_filler_word("umbrella"));
        assert!(!is_filler_word("..."));
        assert!(!is_filler_word(""));
    }

    #[test]
    fn test_group_words_into_cues_respects_max_words_and_gap() {
        let words = vec![
            TranscriptWord {
                text: "Hello".to_string(),
                start: 0.0,
                end: 0.4,
                confidence: 0.95,
                is_filler: false,
            },
            TranscriptWord {
                text: "world".to_string(),
                start: 0.45,
                end: 0.8,
                confidence: 0.96,
                is_filler: false,
            },
            TranscriptWord {
                text: "this".to_string(),
                start: 0.85,
                end: 1.1,
                confidence: 0.92,
                is_filler: false,
            },
            TranscriptWord {
                text: "splits".to_string(),
                start: 2.5, // gap of 1.4s > max_gap 0.8s
                end: 3.0,
                confidence: 0.91,
                is_filler: false,
            },
        ];

        let cues = group_words_into_cues(&words, 2, 0.8);
        assert_eq!(cues.len(), 3);
        assert_eq!(cues[0].id, "cue_1");
        assert_eq!(cues[0].text, "Hello world");
        assert_eq!(cues[0].start, 0.0);
        assert_eq!(cues[0].end, 0.8);
        assert_eq!(cues[1].text, "this");
        assert_eq!(cues[2].text, "splits");
        assert_eq!(cues[2].start, 2.5);
        assert_eq!(cues[2].end, 3.0);
    }

    #[test]
    fn test_build_ass_subtitles_karaoke_and_timestamps() {
        let cues = vec![CaptionCue {
            id: "cue_1".to_string(),
            start: 1.25,
            end: 3.5,
            text: "Hello world".to_string(),
            words: vec![
                TranscriptWord {
                    text: "Hello".to_string(),
                    start: 1.25,
                    end: 2.0,
                    confidence: 0.99,
                    is_filler: false,
                },
                TranscriptWord {
                    text: "world".to_string(),
                    start: 2.0,
                    end: 3.5,
                    confidence: 0.98,
                    is_filler: false,
                },
            ],
        }];

        let ass = build_ass_subtitles(&cues, "karaoke", 1920, 1080);
        assert!(ass.contains("[Script Info]"));
        assert!(ass.contains("PlayResX: 1920"));
        assert!(ass.contains("PlayResY: 1080"));
        assert!(ass.contains("[V4+ Styles]"));
        assert!(ass.contains("Style: Karaoke,"));
        assert!(ass.contains("[Events]"));
        assert!(ass.contains("Dialogue: 0,0:00:01.25,0:00:03.50,Karaoke,,0,0,0,,{\\k75}Hello {\\k150}world"));
    }

    #[test]
    fn test_build_ass_subtitles_all_styles() {
        let cues = vec![CaptionCue {
            id: "cue_1".to_string(),
            start: 0.0,
            end: 1.0,
            text: "Test {line}".to_string(),
            words: vec![],
        }];

        for style in ["clean", "bold-pop", "boxed", "lower-third"] {
            let ass = build_ass_subtitles(&cues, style, 1280, 720);
            assert!(ass.contains("PlayResX: 1280"));
            assert!(ass.contains("PlayResY: 720"));
            assert!(ass.contains("Test \\{line\\}"));
        }
    }

    #[test]
    fn test_parse_whisper_json_openai_and_whisper_cpp() {
        let openai_json = r#"{
            "language": "en",
            "segments": [
                {
                    "start": 0.0,
                    "end": 1.8,
                    "text": "Um hello world",
                    "words": [
                        { "word": "Um", "start": 0.0, "end": 0.3, "probability": 0.88 },
                        { "word": "hello", "start": 0.4, "end": 0.9, "probability": 0.97 },
                        { "word": "world", "start": 0.95, "end": 1.8, "probability": 0.99 }
                    ]
                }
            ]
        }"#;

        let res = parse_whisper_json(openai_json, "en", 2.0).unwrap();
        assert_eq!(res.language, "en");
        assert_eq!(res.duration, 2.0);
        assert_eq!(res.backend, "whisper-cli");
        assert_eq!(res.words.len(), 3);
        assert!(res.words[0].is_filler);
        assert!(!res.words[1].is_filler);
        assert_eq!(res.cues.len(), 1);
        assert_eq!(res.cues[0].text, "Um hello world");

        let cpp_json = r#"{
            "result": { "language": "es" },
            "transcription": [
                {
                    "offsets": { "from": 0, "to": 1500 },
                    "text": " Hola mundo",
                    "tokens": [
                        { "text": "[_BEG_]", "offsets": { "from": 0, "to": 0 }, "p": 1.0 },
                        { "text": " Ho", "offsets": { "from": 100, "to": 300 }, "p": 0.9 },
                        { "text": "la", "offsets": { "from": 300, "to": 500 }, "p": 0.95 },
                        { "text": " mundo", "offsets": { "from": 600, "to": 1500 }, "p": 0.98 }
                    ]
                }
            ]
        }"#;

        let cpp_res = parse_whisper_json(cpp_json, "en", 0.0).unwrap();
        assert_eq!(cpp_res.language, "es");
        assert_eq!(cpp_res.duration, 1.5);
        assert_eq!(cpp_res.words.len(), 2);
        assert_eq!(cpp_res.words[0].text, "Hola");
        assert_eq!(cpp_res.words[0].start, 0.1);
        assert_eq!(cpp_res.words[0].end, 0.5);
        assert_eq!(cpp_res.words[1].text, "mundo");
    }
}
