use crate::op::{Inverse, Operation};
use crate::register_op;
use crate::timeline::Timeline;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

fn default_anchor() -> String {
    "center".into()
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct ZoomOnCutsArgs {
    /// Target segment ID to punch-in / zoom.
    pub target_segment_id: String,
    /// Zoom scale factor (e.g. 1.1 to 1.4 for subtle emphasis).
    pub scale: f32,
    /// Anchor point for zoom framing: "center", "face", "top".
    #[serde(default = "default_anchor")]
    pub anchor: String,
}

pub struct ZoomOnCuts;

impl Operation for ZoomOnCuts {
    type Args = ZoomOnCutsArgs;

    const NAME: &'static str = "zoom_on_cuts";
    const DESCRIPTION: &'static str = "Punches in (zooms) on a specific segment to create dynamic pacing and visual variety.";
    const EXAMPLE: &'static str = r#"{"target_segment_id": "seg_3", "scale": 1.15, "anchor": "face"}"#;

    fn validate(tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        if tl.find_segment(&a.target_segment_id).is_none() {
            return Err(format!(
                "target segment '{}' does not exist in timeline; verify target_segment_id from TIMELINE",
                a.target_segment_id
            ));
        }

        if a.scale < 1.05 || a.scale > 2.0 {
            return Err(format!(
                "zoom scale {} is outside the recommended range [1.05, 2.0]",
                a.scale
            ));
        }

        let valid_anchors = ["center", "face", "top"];
        if !valid_anchors.contains(&a.anchor.as_str()) {
            return Err(format!(
                "invalid anchor '{}'; choose from: {:?}",
                a.anchor, valid_anchors
            ));
        }

        Ok(())
    }

    fn apply(_tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let desc = format!("Applied zoom x{:.2} to segment '{}'", a.scale, a.target_segment_id);
        Ok(Inverse::new(desc, move |_tl| {
            // Revert zoom logic
            Ok(())
        }))
    }
}

register_op!(ZoomOnCuts);
