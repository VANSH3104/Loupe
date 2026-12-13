use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::fmt;

/// Stable identifier for a timeline clip.
pub type ClipId = String;

/// Identifier for a text/caption style preset.
pub type PresetId = String;

/// Single recognized word with timeline-aligned timestamps in seconds.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Word {
    pub text: String,
    pub start: f64,
    pub end: f64,
    pub confidence: f32,
}

/// Sentence-level master unit. IDs are stable and never reused.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Sentence {
    pub id: u64,
    pub start: f64,
    pub end: f64,
    pub words: Vec<Word>,
    pub speaker: Option<String>,
    /// Optional per-sentence BCP-47 override for mixed-language audio.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
}

impl Sentence {
    /// Returns the joined plain text of the sentence's words.
    pub fn text(&self) -> String {
        self.words
            .iter()
            .map(|w| w.text.as_str())
            .collect::<Vec<_>>()
            .join(" ")
    }
}

/// Master transcript for a source clip (single timing master for all tracks).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Transcript {
    pub id: u64,
    /// BCP-47 language tag (e.g. `"en"`, `"hi"`, `"ja"`).
    pub language: String,
    pub source_clip: ClipId,
    pub sentences: Vec<Sentence>,
}

/// Single displayable caption line referencing its master `sentence_id`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct CaptionLine {
    pub sentence_id: u64,
    pub text: String,
    pub start: f64,
    pub end: f64,
    /// True if translation failed/fell back to source text and needs review.
    #[serde(default)]
    pub flagged: bool,
}

/// Styled caption track derived from a master `Transcript`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct CaptionTrack {
    pub language: String,
    pub transcript_id: u64,
    pub lines: Vec<CaptionLine>,
    pub style_preset: PresetId,
    /// True when a master sentence's text changed after this track was generated.
    pub stale: bool,
    /// Optional second language shown as line 2 (bilingual subtitles).
    pub bilingual_with: Option<String>,
    /// Optional karaoke word-highlight flag (uses master `Transcript` word timings).
    #[serde(default)]
    pub karaoke: bool,
}

/// Supported subtitle export formats.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum ExportFormat {
    Srt,
    Vtt,
}

/// Translation tone hint passed to `Translator`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, Default)]
#[serde(rename_all = "snake_case")]
pub enum TranslationTone {
    #[default]
    Natural,
    Formal,
    Casual,
    Concise,
}

/// Glossary rule forcing or preserving a term during translation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct GlossaryEntry {
    pub source: String,
    pub target: String,
}

/// Pipeline error type.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum CaptionError {
    Cancelled,
    NoSpeechDetected,
    InvalidInput(String),
    Backend(String),
    Validation(String),
}

impl fmt::Display for CaptionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Cancelled => write!(f, "Operation cancelled"),
            Self::NoSpeechDetected => write!(f, "No speech detected in audio"),
            Self::InvalidInput(msg) => write!(f, "Invalid input: {msg}"),
            Self::Backend(msg) => write!(f, "Backend error: {msg}"),
            Self::Validation(msg) => write!(f, "Validation error: {msg}"),
        }
    }
}

impl std::error::Error for CaptionError {}
