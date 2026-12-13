use crate::captions::{
    burn_in_text_overlays, export_srt, export_vtt, retime_translated_sentence,
    segment_words_into_lines, CaptionLine, CaptionTrack, ExportFormat, GlossaryEntry, PresetId,
    SegmenterConfig, Sentence, Transcript, Word,
};
use crate::op::{Inverse, Operation};
use crate::register_op;
use crate::timeline::Timeline;
use schemars::JsonSchema;
use serde::Deserialize;

// ---------------------------------------------------------------------------
// 1. GenerateTranscript
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize, JsonSchema)]
pub struct GenerateTranscriptArgs {
    pub clip: String,
    #[serde(default)]
    pub language: Option<String>,
    /// Pre-computed transcript sentences (when async ASR ran outside the sync Op commit).
    #[serde(default)]
    pub sentences: Option<Vec<Sentence>>,
    #[serde(default)]
    pub style_preset: Option<PresetId>,
}

pub struct GenerateTranscript;

impl Operation for GenerateTranscript {
    type Args = GenerateTranscriptArgs;

    const NAME: &'static str = "generate_transcript";
    const DESCRIPTION: &'static str = "Commit a generated master Transcript for a clip.";
    const EXAMPLE: &'static str =
        r#"{"op":"generate_transcript","args":{"clip":"clip_1","language":"en"}}"#;

    fn validate(_tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        if a.clip.trim().is_empty() {
            return Err("clip id cannot be empty".into());
        }
        Ok(())
    }

    fn apply(tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let next_id = tl.transcripts.iter().map(|t| t.id).max().unwrap_or(0) + 1;
        let lang = a.language.unwrap_or_else(|| "en".into());
        let sentences = a.sentences.unwrap_or_else(|| {
            tl.segments
                .iter()
                .filter(|s| !s.deleted)
                .enumerate()
                .map(|(i, s)| Sentence {
                    id: (i as u64) + 1,
                    start: s.start,
                    end: s.end,
                    words: s
                        .transcript
                        .split_whitespace()
                        .map(|w| Word {
                            text: w.to_string(),
                            start: s.start,
                            end: s.end,
                            confidence: 0.95,
                        })
                        .collect(),
                    speaker: Some(s.speaker.clone()),
                    language: None,
                })
                .collect()
        });

        let transcript = Transcript {
            id: next_id,
            language: lang.clone(),
            source_clip: a.clip.clone(),
            sentences,
        };
        tl.transcripts.push(transcript);

        let created_track = if let Some(preset) = a.style_preset {
            let tr = tl.transcripts.last().unwrap();
            let track = build_source_track(tr, preset);
            tl.caption_tracks.push(track);
            true
        } else {
            false
        };

        Ok(Inverse::new(
            format!("Undo generate_transcript #{next_id}"),
            move |tl| {
                tl.transcripts.retain(|t| t.id != next_id);
                if created_track {
                    tl.caption_tracks
                        .retain(|tr| !(tr.transcript_id == next_id && tr.language == lang));
                }
                Ok(())
            },
        ))
    }
}
register_op!(GenerateTranscript);

// ---------------------------------------------------------------------------
// 2. EditSentence
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize, JsonSchema)]
pub struct EditSentenceArgs {
    pub transcript_id: u64,
    pub sentence_id: u64,
    pub new_text: String,
}

pub struct EditSentence;

impl Operation for EditSentence {
    type Args = EditSentenceArgs;

    const NAME: &'static str = "edit_sentence";
    const DESCRIPTION: &'static str =
        "Edit a master transcript sentence and mark dependent caption tracks stale.";
    const EXAMPLE: &'static str =
        r#"{"op":"edit_sentence","args":{"transcript_id":1,"sentence_id":1,"new_text":"Hello world."}}"#;

    fn validate(tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        let tr = tl
            .transcripts
            .iter()
            .find(|t| t.id == a.transcript_id)
            .ok_or_else(|| format!("Transcript {} not found", a.transcript_id))?;
        if !tr.sentences.iter().any(|s| s.id == a.sentence_id) {
            return Err(format!("Sentence {} not found", a.sentence_id));
        }
        Ok(())
    }

    fn apply(tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let tr = tl
            .transcripts
            .iter_mut()
            .find(|t| t.id == a.transcript_id)
            .ok_or_else(|| format!("Transcript {} not found", a.transcript_id))?;
        let sent = tr
            .sentences
            .iter_mut()
            .find(|s| s.id == a.sentence_id)
            .ok_or_else(|| format!("Sentence {} not found", a.sentence_id))?;

        let prev_words = sent.words.clone();
        let tokens: Vec<&str> = a.new_text.split_whitespace().collect();
        let dur = (sent.end - sent.start).max(0.1);
        let step = dur / (tokens.len().max(1) as f64);
        sent.words = tokens
            .into_iter()
            .enumerate()
            .map(|(i, tok)| Word {
                text: tok.to_string(),
                start: sent.start + (i as f64) * step,
                end: sent.start + ((i + 1) as f64) * step,
                confidence: 1.0,
            })
            .collect();

        let prev_stale: Vec<(String, bool)> = tl
            .caption_tracks
            .iter_mut()
            .filter(|ct| ct.transcript_id == a.transcript_id)
            .map(|ct| {
                let was = ct.stale;
                ct.stale = true;
                (ct.language.clone(), was)
            })
            .collect();

        let tid = a.transcript_id;
        let sid = a.sentence_id;
        Ok(Inverse::new("Undo edit_sentence", move |tl| {
            if let Some(tr) = tl.transcripts.iter_mut().find(|t| t.id == tid) {
                if let Some(s) = tr.sentences.iter_mut().find(|s| s.id == sid) {
                    s.words = prev_words;
                }
            }
            for (lang, was) in prev_stale {
                if let Some(ct) = tl
                    .caption_tracks
                    .iter_mut()
                    .find(|c| c.transcript_id == tid && c.language == lang)
                {
                    ct.stale = was;
                }
            }
            Ok(())
        }))
    }
}
register_op!(EditSentence);

// ---------------------------------------------------------------------------
// 3. CreateCaptionTrack
// ---------------------------------------------------------------------------

fn build_source_track(tr: &Transcript, style_preset: PresetId) -> CaptionTrack {
    let cfg = SegmenterConfig::for_language(&tr.language);
    let mut lines: Vec<CaptionLine> = Vec::new();
    for s in &tr.sentences {
        let segs = segment_words_into_lines(&s.words, &tr.language, &cfg);
        if segs.is_empty() {
            lines.push(CaptionLine {
                sentence_id: s.id,
                text: s.text(),
                start: s.start,
                end: s.end,
                flagged: false,
            });
        } else {
            for (text, start, end) in segs {
                lines.push(CaptionLine {
                    sentence_id: s.id,
                    text,
                    start,
                    end,
                    flagged: false,
                });
            }
        }
    }
    CaptionTrack {
        language: tr.language.clone(),
        transcript_id: tr.id,
        lines,
        style_preset,
        stale: false,
        bilingual_with: None,
        karaoke: false,
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CreateCaptionTrackArgs {
    pub transcript_id: u64,
    pub language: String,
    pub style_preset: PresetId,
}

pub struct CreateCaptionTrack;

impl Operation for CreateCaptionTrack {
    type Args = CreateCaptionTrackArgs;

    const NAME: &'static str = "create_caption_track";
    const DESCRIPTION: &'static str = "Create a source-language CaptionTrack from a Transcript.";
    const EXAMPLE: &'static str = r#"{"op":"create_caption_track","args":{"transcript_id":1,"language":"en","style_preset":"bold-pop"}}"#;

    fn validate(tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        if !tl.transcripts.iter().any(|t| t.id == a.transcript_id) {
            return Err(format!("Transcript {} not found", a.transcript_id));
        }
        Ok(())
    }

    fn apply(tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let tr = tl
            .transcripts
            .iter()
            .find(|t| t.id == a.transcript_id)
            .ok_or_else(|| format!("Transcript {} not found", a.transcript_id))?
            .clone();
        let mut track = build_source_track(&tr, a.style_preset);
        track.language = a.language.clone();

        let prev_idx = tl
            .caption_tracks
            .iter()
            .position(|c| c.transcript_id == a.transcript_id && c.language == a.language);
        let prev_track = prev_idx.map(|i| tl.caption_tracks[i].clone());
        if let Some(i) = prev_idx {
            tl.caption_tracks[i] = track;
        } else {
            tl.caption_tracks.push(track);
        }

        let tid = a.transcript_id;
        let lang = a.language;
        Ok(Inverse::new("Undo create_caption_track", move |tl| {
            if let Some(old) = prev_track {
                if let Some(pos) = tl
                    .caption_tracks
                    .iter()
                    .position(|c| c.transcript_id == tid && c.language == lang)
                {
                    tl.caption_tracks[pos] = old;
                }
            } else {
                tl.caption_tracks
                    .retain(|c| !(c.transcript_id == tid && c.language == lang));
            }
            Ok(())
        }))
    }
}
register_op!(CreateCaptionTrack);

// ---------------------------------------------------------------------------
// 4. TranslateTrack
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize, JsonSchema)]
pub struct TranslateTrackArgs {
    pub transcript_id: u64,
    pub target_language: String,
    pub style_preset: PresetId,
    #[serde(default)]
    pub glossary: Vec<GlossaryEntry>,
    /// Pre-computed translated text keyed by `sentence_id` from async Translator.
    #[serde(default)]
    pub translated_sentences: std::collections::HashMap<u64, String>,
}

pub struct TranslateTrack;

impl Operation for TranslateTrack {
    type Args = TranslateTrackArgs;

    const NAME: &'static str = "translate_track";
    const DESCRIPTION: &'static str =
        "Commit a translated CaptionTrack derived from a master Transcript.";
    const EXAMPLE: &'static str = r#"{"op":"translate_track","args":{"transcript_id":1,"target_language":"hi","style_preset":"bold-pop"}}"#;

    fn validate(tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        if !tl.transcripts.iter().any(|t| t.id == a.transcript_id) {
            return Err(format!("Transcript {} not found", a.transcript_id));
        }
        Ok(())
    }

    fn apply(tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let tr = tl
            .transcripts
            .iter()
            .find(|t| t.id == a.transcript_id)
            .ok_or_else(|| format!("Transcript {} not found", a.transcript_id))?
            .clone();

        let cfg = SegmenterConfig::for_language(&a.target_language);
        let mut lines: Vec<CaptionLine> = Vec::new();

        for sent in &tr.sentences {
            let (raw_text, flagged) = match a.translated_sentences.get(&sent.id) {
                Some(t) if !t.trim().is_empty() => (t.trim().to_string(), false),
                _ => (sent.text(), !a.translated_sentences.is_empty()),
            };
            let mut text = raw_text;
            for g in &a.glossary {
                if !g.source.is_empty() && sent.text().contains(&g.source) && !text.contains(&g.target) {
                    text = text.replace(&g.source, &g.target);
                }
            }
            lines.extend(retime_translated_sentence(
                sent,
                &text,
                &a.target_language,
                flagged,
                &cfg,
            ));
        }

        let new_track = CaptionTrack {
            language: a.target_language.clone(),
            transcript_id: a.transcript_id,
            lines,
            style_preset: a.style_preset,
            stale: false,
            bilingual_with: None,
            karaoke: false,
        };

        let prev = tl
            .caption_tracks
            .iter()
            .position(|c| c.transcript_id == a.transcript_id && c.language == a.target_language)
            .map(|i| {
                let old = tl.caption_tracks[i].clone();
                tl.caption_tracks[i] = new_track.clone();
                old
            });
        if prev.is_none() {
            tl.caption_tracks.push(new_track);
        }

        let tid = a.transcript_id;
        let lang = a.target_language;
        Ok(Inverse::new("Undo translate_track", move |tl| {
            if let Some(old) = prev {
                if let Some(i) = tl
                    .caption_tracks
                    .iter()
                    .position(|c| c.transcript_id == tid && c.language == lang)
                {
                    tl.caption_tracks[i] = old;
                }
            } else {
                tl.caption_tracks
                    .retain(|c| !(c.transcript_id == tid && c.language == lang));
            }
            Ok(())
        }))
    }
}
register_op!(TranslateTrack);

// ---------------------------------------------------------------------------
// 5. RetranslateStale
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RetranslateStaleArgs {
    pub track: String,
    #[serde(default)]
    pub translated_sentences: std::collections::HashMap<u64, String>,
}

pub struct RetranslateStale;

impl Operation for RetranslateStale {
    type Args = RetranslateStaleArgs;

    const NAME: &'static str = "retranslate_stale";
    const DESCRIPTION: &'static str = "Refresh a stale CaptionTrack from its master Transcript.";
    const EXAMPLE: &'static str = r#"{"op":"retranslate_stale","args":{"track":"hi"}}"#;

    fn validate(tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        if !tl.caption_tracks.iter().any(|c| c.language == a.track) {
            return Err(format!("CaptionTrack '{}' not found", a.track));
        }
        Ok(())
    }

    fn apply(tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let idx = tl
            .caption_tracks
            .iter()
            .position(|c| c.language == a.track)
            .ok_or_else(|| format!("CaptionTrack '{}' not found", a.track))?;
        let old_track = tl.caption_tracks[idx].clone();
        let tr = tl
            .transcripts
            .iter()
            .find(|t| t.id == old_track.transcript_id)
            .ok_or_else(|| format!("Transcript {} not found", old_track.transcript_id))?
            .clone();

        let cfg = SegmenterConfig::for_language(&old_track.language);
        let mut lines = Vec::new();
        for sent in &tr.sentences {
            let text = a
                .translated_sentences
                .get(&sent.id)
                .cloned()
                .unwrap_or_else(|| sent.text());
            lines.extend(retime_translated_sentence(
                sent,
                &text,
                &old_track.language,
                false,
                &cfg,
            ));
        }

        tl.caption_tracks[idx].lines = lines;
        tl.caption_tracks[idx].stale = false;

        Ok(Inverse::new("Undo retranslate_stale", move |tl| {
            if let Some(pos) = tl.caption_tracks.iter().position(|c| c.language == old_track.language) {
                tl.caption_tracks[pos] = old_track;
            }
            Ok(())
        }))
    }
}
register_op!(RetranslateStale);

// ---------------------------------------------------------------------------
// 6. ApplyCaptionStyle
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ApplyCaptionStyleArgs {
    pub track: String,
    pub preset: PresetId,
}

pub struct ApplyCaptionStyle;

impl Operation for ApplyCaptionStyle {
    type Args = ApplyCaptionStyleArgs;

    const NAME: &'static str = "apply_caption_style";
    const DESCRIPTION: &'static str = "Apply a text style preset to a CaptionTrack.";
    const EXAMPLE: &'static str =
        r#"{"op":"apply_caption_style","args":{"track":"en","preset":"karaoke"}}"#;

    fn validate(tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        if !tl.caption_tracks.iter().any(|c| c.language == a.track) {
            return Err(format!("CaptionTrack '{}' not found", a.track));
        }
        Ok(())
    }

    fn apply(tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let track = tl
            .caption_tracks
            .iter_mut()
            .find(|c| c.language == a.track)
            .ok_or_else(|| format!("CaptionTrack '{}' not found", a.track))?;
        let old_preset = track.style_preset.clone();
        track.style_preset = a.preset.clone();
        let lang = a.track;
        Ok(Inverse::new("Undo apply_caption_style", move |tl| {
            if let Some(c) = tl.caption_tracks.iter_mut().find(|c| c.language == lang) {
                c.style_preset = old_preset;
            }
            Ok(())
        }))
    }
}
register_op!(ApplyCaptionStyle);

// ---------------------------------------------------------------------------
// 7. ExportCaptions
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ExportCaptionsArgs {
    pub track: String,
    pub format: ExportFormat,
    #[serde(default)]
    pub burn_in: bool,
}

pub struct ExportCaptions;

impl Operation for ExportCaptions {
    type Args = ExportCaptionsArgs;

    const NAME: &'static str = "export_captions";
    const DESCRIPTION: &'static str =
        "Export a CaptionTrack to SRT/VTT or burn lines into TextOverlays.";
    const EXAMPLE: &'static str =
        r#"{"op":"export_captions","args":{"track":"en","format":"srt"}}"#;

    fn validate(tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        if !tl.caption_tracks.iter().any(|c| c.language == a.track) {
            return Err(format!("CaptionTrack '{}' not found", a.track));
        }
        Ok(())
    }

    fn apply(tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let track = tl
            .caption_tracks
            .iter()
            .find(|c| c.language == a.track)
            .ok_or_else(|| format!("CaptionTrack '{}' not found", a.track))?
            .clone();

        let secondary = track
            .bilingual_with
            .as_ref()
            .and_then(|sec| tl.caption_tracks.iter().find(|c| &c.language == sec));

        let exported = match a.format {
            ExportFormat::Srt => export_srt(&track),
            ExportFormat::Vtt => export_vtt(&track),
        };
        let key = format!("{}:{:?}", track.language, a.format);
        let prev_export = tl.exported_captions.insert(key.clone(), exported);

        let added_ids: Vec<String> = if a.burn_in {
            let overlays = burn_in_text_overlays(&track, secondary);
            let ids: Vec<String> = overlays.iter().map(|o| o.id.clone()).collect();
            tl.text_overlays.extend(overlays);
            ids
        } else {
            Vec::new()
        };

        Ok(Inverse::new("Undo export_captions", move |tl| {
            if let Some(old) = prev_export {
                tl.exported_captions.insert(key, old);
            } else {
                tl.exported_captions.remove(&key);
            }
            if !added_ids.is_empty() {
                tl.text_overlays.retain(|o| !added_ids.contains(&o.id));
            }
            Ok(())
        }))
    }
}
register_op!(ExportCaptions);
