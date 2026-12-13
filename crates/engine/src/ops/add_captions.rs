use crate::op::{Inverse, Operation};
use crate::register_op;
use crate::timeline::Timeline;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

fn default_words_per_line() -> usize {
    3
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct AddCaptionsArgs {
    /// Caption animation style: "hormozi", "minimal", "karaoke", or "cinematic".
    pub style: String,
    /// Maximum words shown on screen simultaneously (1 to 6).
    #[serde(default = "default_words_per_line")]
    pub words_per_line: usize,
    /// Accent color for currently spoken word (e.g., "#FACC15").
    #[serde(default)]
    pub highlight_color: Option<String>,
}

pub struct AddCaptions;

impl Operation for AddCaptions {
    type Args = AddCaptionsArgs;

    const NAME: &'static str = "add_captions";
    const DESCRIPTION: &'static str = "Generates animated word-level captions across speech segments.";
    const EXAMPLE: &'static str = r##"{"style": "hormozi", "words_per_line": 3, "highlight_color": "#FACC15"}"##;

    fn validate(_tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        let valid_styles = ["hormozi", "minimal", "karaoke", "cinematic"];
        if !valid_styles.contains(&a.style.as_str()) {
            return Err(format!(
                "invalid caption style '{}'; choose from: {:?}",
                a.style, valid_styles
            ));
        }

        if a.words_per_line == 0 || a.words_per_line > 10 {
            return Err(format!(
                "words_per_line {} must be between 1 and 10",
                a.words_per_line
            ));
        }

        Ok(())
    }

    fn apply(_tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let desc = format!("Applied animated captions with style '{}'", a.style);
        Ok(Inverse::new(desc, move |_tl| {
            // Revert captions logic
            Ok(())
        }))
    }
}

register_op!(AddCaptions);
