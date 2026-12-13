use crate::captions::types::ExportFormat;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// Simple tool spec exposed to the prompt-driven AI editor.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaptionAiToolSpec {
    pub name: &'static str,
    pub description: &'static str,
    pub parameters: Value,
}

/// Parsed AI tool call with simple enums & IDs (no raw timing or styling values).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "tool", rename_all = "snake_case")]
pub enum CaptionAiToolCall {
    GenerateCaptions {
        clip_id: String,
        #[serde(default)]
        language: Option<String>,
        #[serde(default = "default_preset")]
        style_preset: String,
    },
    TranslateCaptions {
        transcript_id: u64,
        target_language: String,
        #[serde(default = "default_preset")]
        style_preset: String,
    },
    SetCaptionStyle {
        language: String,
        style_preset: String,
    },
    ExportCaptions {
        language: String,
        format: ExportFormat,
    },
}

fn default_preset() -> String {
    "bold-pop".to_string()
}

/// Returns the 4 caption tools exposed to the prompt-driven AI editor.
pub fn caption_ai_tool_catalog() -> Vec<CaptionAiToolSpec> {
    vec![
        CaptionAiToolSpec {
            name: "generate_captions",
            description: "Transcribe a clip and create a master caption track.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "clip_id": { "type": "string" },
                    "language": { "type": ["string", "null"] },
                    "style_preset": { "type": "string", "enum": ["classic-bottom", "bold-pop", "karaoke", "minimal-pill"] }
                },
                "required": ["clip_id"]
            }),
        },
        CaptionAiToolSpec {
            name: "translate_captions",
            description: "Translate an existing transcript into a target BCP-47 language.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "transcript_id": { "type": "integer" },
                    "target_language": { "type": "string" },
                    "style_preset": { "type": "string", "enum": ["classic-bottom", "bold-pop", "karaoke", "minimal-pill"] }
                },
                "required": ["transcript_id", "target_language"]
            }),
        },
        CaptionAiToolSpec {
            name: "set_caption_style",
            description: "Apply a text style preset to a caption track.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "language": { "type": "string" },
                    "style_preset": { "type": "string", "enum": ["classic-bottom", "bold-pop", "karaoke", "minimal-pill"] }
                },
                "required": ["language", "style_preset"]
            }),
        },
        CaptionAiToolSpec {
            name: "export_captions",
            description: "Export a caption track to SRT or VTT.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "language": { "type": "string" },
                    "format": { "type": "string", "enum": ["srt", "vtt"] }
                },
                "required": ["language", "format"]
            }),
        },
    ]
}

/// Maps an AI tool call into the corresponding engine `Op` name and JSON arguments.
pub fn execute_caption_ai_tool(call: CaptionAiToolCall) -> (&'static str, Value) {
    match call {
        CaptionAiToolCall::GenerateCaptions {
            clip_id,
            language,
            style_preset,
        } => (
            "generate_transcript",
            json!({
                "clip": clip_id,
                "language": language,
                "style_preset": style_preset,
            }),
        ),
        CaptionAiToolCall::TranslateCaptions {
            transcript_id,
            target_language,
            style_preset,
        } => (
            "translate_track",
            json!({
                "transcript_id": transcript_id,
                "target_language": target_language,
                "style_preset": style_preset,
                "glossary": [],
            }),
        ),
        CaptionAiToolCall::SetCaptionStyle {
            language,
            style_preset,
        } => (
            "apply_caption_style",
            json!({
                "track": language,
                "preset": style_preset,
            }),
        ),
        CaptionAiToolCall::ExportCaptions { language, format } => (
            "export_captions",
            json!({
                "track": language,
                "format": format,
            }),
        ),
    }
}
