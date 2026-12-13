use serde::{Deserialize, Serialize};

/// Broad script family used for line-width weighting, RTL, and font fallback.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScriptKind {
    Latin,
    Devanagari,
    Arabic,
    Cjk,
}

/// Language-specific layout rules for subtitle rendering and segmentation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CaptionLayoutSpec {
    pub script: ScriptKind,
    pub rtl: bool,
    pub max_chars_per_line: usize,
    /// True for scripts without mandatory ASCII spaces between words (e.g. ja, zh).
    pub allow_char_wrap: bool,
    /// Ordered font fallback chain for renderer / ASS export.
    pub font_fallbacks: Vec<String>,
}

/// Detects the primary script for a BCP-47 language tag.
pub fn detect_script(language: &str) -> ScriptKind {
    let lang = language.trim().to_ascii_lowercase();
    let base = lang.split(['-', '_']).next().unwrap_or("en");
    match base {
        "hi" | "mr" | "ne" | "sa" => ScriptKind::Devanagari,
        "ar" | "fa" | "ur" | "he" => ScriptKind::Arabic,
        "ja" | "zh" | "ko" => ScriptKind::Cjk,
        _ => ScriptKind::Latin,
    }
}

/// Returns script-aware layout rules, font fallback chains, and line limits.
pub fn layout_for_language(language: &str) -> CaptionLayoutSpec {
    match detect_script(language) {
        ScriptKind::Devanagari => CaptionLayoutSpec {
            script: ScriptKind::Devanagari,
            rtl: false,
            max_chars_per_line: 38,
            allow_char_wrap: false,
            font_fallbacks: vec![
                "Noto Sans Devanagari".into(),
                "Kohinoor Devanagari".into(),
                "Inter".into(),
                "sans-serif".into(),
            ],
        },
        ScriptKind::Arabic => CaptionLayoutSpec {
            script: ScriptKind::Arabic,
            rtl: true,
            max_chars_per_line: 38,
            allow_char_wrap: false,
            font_fallbacks: vec![
                "Noto Sans Arabic".into(),
                "Geeza Pro".into(),
                "Inter".into(),
                "sans-serif".into(),
            ],
        },
        ScriptKind::Cjk => CaptionLayoutSpec {
            script: ScriptKind::Cjk,
            rtl: false,
            max_chars_per_line: 18,
            allow_char_wrap: true,
            font_fallbacks: vec![
                "Noto Sans JP".into(),
                "Noto Sans SC".into(),
                "Hiragino Sans".into(),
                "sans-serif".into(),
            ],
        },
        ScriptKind::Latin => CaptionLayoutSpec {
            script: ScriptKind::Latin,
            rtl: false,
            max_chars_per_line: 42,
            allow_char_wrap: false,
            font_fallbacks: vec![
                "Inter".into(),
                "SF Pro Display".into(),
                "Arial".into(),
                "sans-serif".into(),
            ],
        },
    }
}

/// Script-weighted character length used by `Retimer` so CJK glyphs carry
/// proportional reading weight relative to Latin letters.
pub fn weighted_char_len(text: &str, script: ScriptKind) -> f64 {
    let mult = match script {
        ScriptKind::Cjk => 2.2,
        ScriptKind::Devanagari | ScriptKind::Arabic => 1.15,
        ScriptKind::Latin => 1.0,
    };
    (text.chars().filter(|c| !c.is_whitespace()).count().max(1) as f64) * mult
}
