use crate::op::{Inverse, Operation};
use crate::register_op;
use crate::timeline::Timeline;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct CutRangeArgs {
    /// List of segment IDs to remove from the timeline.
    pub segment_ids: Vec<String>,
    /// Brief explanation of why this cut was made (e.g., "dead air", "repeated take").
    #[serde(default)]
    pub reason: Option<String>,
}

pub struct CutRange;

impl Operation for CutRange {
    type Args = CutRangeArgs;

    const NAME: &'static str = "cut_range";
    const DESCRIPTION: &'static str = "Removes one or more segments from the timeline by their IDs.";
    const EXAMPLE: &'static str = r#"{"segment_ids": ["seg_2", "seg_3"], "reason": "repeated take"}"#;

    fn validate(tl: &Timeline, a: &Self::Args) -> Result<(), String> {
        if a.segment_ids.is_empty() {
            return Err("segment_ids cannot be empty; provide at least one segment id to cut".into());
        }

        for id in &a.segment_ids {
            if tl.find_segment(id).is_none() {
                return Err(format!("segment '{}' does not exist in timeline; verify segment IDs from TIMELINE", id));
            }
        }
        Ok(())
    }

    fn apply(tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String> {
        let mut affected = Vec::new();
        for id in &a.segment_ids {
            if let Some(seg) = tl.find_segment_mut(id) {
                seg.deleted = true;
                affected.push(id.clone());
            }
        }

        let desc = format!("Cut segments: {}", affected.join(", "));
        Ok(Inverse::new(desc, move |timeline| {
            for id in affected {
                if let Some(seg) = timeline.segments.iter_mut().find(|s| s.id == id) {
                    seg.deleted = false;
                }
            }
            Ok(())
        }))
    }
}

register_op!(CutRange);
