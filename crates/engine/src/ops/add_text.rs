use crate::op::{Inverse, Operation};
use crate::register_op;
use crate::timeline::{TextOverlay, Timeline};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct AddTextArgs {
    /// The target segment ID over which this text should appear.
    pub target_segment_id: String,
    /// The text content to display on screen.
    pub text: String,
    /// On-screen position: "top", "center", "bottom", or "lower_third".
    pub position: String,
    /// Optional style preset: "title", "callout", "minimal".
    #[serde(default)]
    pub style: Option<String>,
}

pub struct AddText;

impl Operation for AddText {
    type Args = AddTextArgs;

    const NAME: &'static str = "add_text";
    const DESCRIPTION: &'static str = "Overlays title, callout, or text on screen during a specific segment.";
    const EXAMPLE: &'static str = r#"{"target_segment_id": "seg_1", "text": "Top 3 Secrets", "position": "lower_third", "style": "title"}"#;

    fn validate(tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        if a.text.trim().is_empty() {
            return Err("text cannot be empty".into());
        }

        if tl.find_segment(&a.target_segment_id).is_none() {
            return Err(format!(
                "target segment '{}' does not exist in timeline; verify target_segment_id from TIMELINE",
                a.target_segment_id
            ));
        }

        let valid_positions = ["top", "center", "bottom", "lower_third"];
        if !valid_positions.contains(&a.position.as_str()) {
            return Err(format!(
                "invalid position '{}'; allowed positions are: {:?}",
                a.position, valid_positions
            ));
        }

        Ok(())
    }

    fn apply(tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let overlay_id = format!("txt_{}", tl.text_overlays.len() + 1);
        let id_clone = overlay_id.clone();

        tl.text_overlays.push(TextOverlay {
            id: overlay_id.clone(),
            target_segment_id: a.target_segment_id,
            text: a.text,
            position: a.position,
            style: a.style,
        });

        let desc = format!("Add text overlay {}", overlay_id);
        Ok(Inverse::new(desc, move |timeline| {
            timeline.text_overlays.retain(|t| t.id != id_clone);
            Ok(())
        }))
    }
}

register_op!(AddText);
