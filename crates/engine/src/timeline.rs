use crate::captions::{CaptionTrack, Transcript};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Energy {
    Low,
    Mid,
    High,
}

impl std::fmt::Display for Energy {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Energy::Low => write!(f, "low"),
            Energy::Mid => write!(f, "mid"),
            Energy::High => write!(f, "high"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Segment {
    pub id: String,
    pub speaker: String,
    pub start: f64,
    pub end: f64,
    pub gap_before: f64,
    pub energy: Energy,
    pub wpm: u32,
    pub fillers: usize,
    pub dupe_of: Option<String>,
    pub transcript: String,
    pub deleted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextOverlay {
    pub id: String,
    pub target_segment_id: String,
    pub text: String,
    pub position: String,
    pub style: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Timeline {
    pub segments: Vec<Segment>,
    pub text_overlays: Vec<TextOverlay>,
    #[serde(default)]
    pub transcripts: Vec<Transcript>,
    #[serde(default)]
    pub caption_tracks: Vec<CaptionTrack>,
    #[serde(default)]
    pub exported_captions: HashMap<String, String>,
}

impl Timeline {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn find_segment(&self, id: &str) -> Option<&Segment> {
        self.segments.iter().find(|s| s.id == id && !s.deleted)
    }

    pub fn find_segment_mut(&mut self, id: &str) -> Option<&mut Segment> {
        self.segments.iter_mut().find(|s| s.id == id && !s.deleted)
    }

    pub fn active_segments(&self) -> impl Iterator<Item = &Segment> {
        self.segments.iter().filter(|s| !s.deleted)
    }

    /// Generates the compact text view for the LLM prompt:
    /// [id] speaker | gap:<silence before, sec> | energy:<low|mid|high> | wpm:<pace> | fillers:<n> | dupe_of:<id>
    /// "transcript text"
    pub fn to_compact_text(&self) -> String {
        let mut out = String::new();
        for seg in self.active_segments() {
            let dupe_part = match &seg.dupe_of {
                Some(parent_id) => format!(" | dupe_of:{}", parent_id),
                None => String::new(),
            };

            out.push_str(&format!(
                "[{}] {} | gap:{:.2} | energy:{} | wpm:{} | fillers:{}{}\n\"{}\"\n",
                seg.id,
                seg.speaker,
                seg.gap_before,
                seg.energy,
                seg.wpm,
                seg.fillers,
                dupe_part,
                seg.transcript
            ));
        }
        out
    }
}
