use crate::op::{Inverse, Operation};
use crate::register_op;
use crate::timeline::Timeline;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

fn default_speed() -> f32 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct SetBackgroundArgs {
    /// The template ID from SHADER_TEMPLATES (e.g., "gradient_flow", "retro_grid", "studio_dark").
    pub template_id: String,
    /// 2-3 palette colors in hex format (e.g., ["#0F172A", "#38BDF8"]).
    #[serde(default)]
    pub colors: Vec<String>,
    /// Subtle animation speed multiplier (range: 0.1 to 2.0).
    #[serde(default = "default_speed")]
    pub speed: f32,
}

pub struct SetBackground;

impl Operation for SetBackground {
    type Args = SetBackgroundArgs;

    const NAME: &'static str = "set_background";
    const DESCRIPTION: &'static str = "Sets a motion shader background template with palette colors and speed.";
    const EXAMPLE: &'static str = r##"{"template_id": "gradient_flow", "colors": ["#0F172A", "#38BDF8"], "speed": 0.8}"##;

    fn validate(_tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        let valid_templates = ["gradient_flow", "retro_grid", "studio_dark", "aurora", "minimal_noise"];
        if !valid_templates.contains(&a.template_id.as_str()) {
            return Err(format!(
                "template '{}' not found in SHADER_TEMPLATES; choose from: {:?}",
                a.template_id, valid_templates
            ));
        }

        if a.speed < 0.1 || a.speed > 2.0 {
            return Err(format!("speed {} is outside the allowed range [0.1, 2.0]", a.speed));
        }

        Ok(())
    }

    fn apply(_tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let desc = format!("Set background to template '{}'", a.template_id);
        Ok(Inverse::new(desc, move |_tl| {
            // Revert background logic
            Ok(())
        }))
    }
}

register_op!(SetBackground);
