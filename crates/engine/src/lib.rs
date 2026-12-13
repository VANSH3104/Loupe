pub mod audio_dsp;
pub mod captions;
pub mod color;
pub mod eval;
pub mod executor;
pub mod geom;
pub mod op;
pub mod ops;
pub mod prompt;
pub mod time;
pub mod timeline;

pub use audio_dsp::{AudioDucking, AudioMasterChain, LoudnessStandard, SpeechEnhancer};
pub use color::{BasicColorCorrection, ColorGrade, ColorWheels, RgbColor};
pub use eval::{AgentClient, AgentLoop, TestCase};
pub use executor::{AgentResponse, ExecutionResult, Executor, RawOpCall};
pub use geom::{Affine, MaskPath, MaskVertex, Rect, Vec2};
pub use op::{Inverse, Operation, OperationEntry};
pub use prompt::PromptBuilder;
pub use time::{Tick, TimeRange, TICKS_PER_SECOND};
pub use timeline::{Energy, Segment, TextOverlay, Timeline};

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample_timeline() -> Timeline {
        let mut tl = Timeline::new();
        tl.segments.push(Segment {
            id: "seg_1".into(),
            speaker: "host".into(),
            start: 0.0,
            end: 3.5,
            gap_before: 0.0,
            energy: Energy::High,
            wpm: 140,
            fillers: 0,
            dupe_of: None,
            transcript: "Welcome to our complete guide on building an AI editor.".into(),
            deleted: false,
        });
        tl.segments.push(Segment {
            id: "seg_2".into(),
            speaker: "host".into(),
            start: 4.2,
            end: 5.0,
            gap_before: 0.7,
            energy: Energy::Low,
            wpm: 90,
            fillers: 2,
            dupe_of: Some("seg_3".into()),
            transcript: "Um, so today we are...".into(),
            deleted: false,
        });
        tl.segments.push(Segment {
            id: "seg_3".into(),
            speaker: "host".into(),
            start: 5.5,
            end: 8.0,
            gap_before: 0.5,
            energy: Energy::High,
            wpm: 150,
            fillers: 0,
            dupe_of: None,
            transcript: "Today we will construct a prompt-driven video engine from scratch.".into(),
            deleted: false,
        });
        tl
    }

    #[test]
    fn test_prompt_builder_contains_registered_ops() {
        let tl = sample_timeline();
        let prompt = PromptBuilder::new(&tl).build();

        assert!(prompt.contains("# AVAILABLE OPERATIONS"));
        assert!(prompt.contains("`cut_range`"));
        assert!(prompt.contains("`add_text`"));
        assert!(prompt.contains("`set_background`"));
        assert!(prompt.contains("`add_captions`"));
        assert!(prompt.contains("`zoom_on_cuts`"));
        assert!(prompt.contains("[seg_1] host"));
        assert!(prompt.contains("dupe_of:seg_3"));

        let op_names: Vec<&str> = OperationEntry::all().map(|op| op.name).collect();
        assert_eq!(op_names.len(), 12);
    }

    #[test]
    fn test_validation_fails_on_nonexistent_id() {
        let tl = sample_timeline();
        let bad_response = AgentResponse {
            ops: vec![RawOpCall {
                name: "cut_range".into(),
                args: json!({ "segment_ids": ["seg_999"] }),
            }],
            message: None,
        };

        let err = Executor::validate_plan(&tl, &bad_response).unwrap_err();
        assert!(err.contains("segment 'seg_999' does not exist"));
    }

    #[test]
    fn test_apply_and_undo() {
        let mut tl = sample_timeline();
        let valid_response = AgentResponse {
            ops: vec![
                RawOpCall {
                    name: "cut_range".into(),
                    args: json!({ "segment_ids": ["seg_2"] }),
                },
                RawOpCall {
                    name: "add_text".into(),
                    args: json!({
                        "target_segment_id": "seg_1",
                        "text": "Intro Title",
                        "position": "lower_third"
                    }),
                },
            ],
            message: Some("Removed repeated take and added lower third title.".into()),
        };

        let res = Executor::apply_plan(&mut tl, valid_response).expect("Execution failed");
        assert_eq!(res.applied_count, 2);
        assert!(tl.find_segment("seg_2").is_none()); // Deleted
        assert_eq!(tl.text_overlays.len(), 1);

        // Test undo!
        for inverse in res.undo_stack.into_iter().rev() {
            inverse.undo(&mut tl).expect("Undo failed");
        }

        assert!(tl.find_segment("seg_2").is_some()); // Restored
        assert_eq!(tl.text_overlays.len(), 0); // Removed
    }

    struct MockAgent {
        attempt_count: std::sync::atomic::AtomicUsize,
    }

    impl AgentClient for MockAgent {
        fn query(&self, _prompt: &str, history: &[String]) -> Result<String, String> {
            let attempt = self.attempt_count.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            if attempt == 0 {
                // First attempt: returns an invalid segment ID "seg_nonexistent"
                Ok(r#"{"ops": [{"name": "cut_range", "args": {"segment_ids": ["seg_nonexistent"]}}]}"#.into())
            } else {
                // Second attempt: inspects error in history and corrects it!
                assert!(history.iter().any(|h| h.contains("does not exist in timeline")));
                Ok(r#"{"ops": [{"name": "cut_range", "args": {"segment_ids": ["seg_2"]}}]}"#.into())
            }
        }
    }

    #[test]
    fn test_retry_loop_recovers_from_validation_error() {
        let mut tl = sample_timeline();
        let agent = MockAgent {
            attempt_count: std::sync::atomic::AtomicUsize::new(0),
        };

        let mut loop_runner = AgentLoop::new(&mut tl, agent);
        let result = loop_runner.execute("Please delete the repeated take").expect("Loop should succeed");

        assert_eq!(result.applied_count, 1);
        assert!(tl.find_segment("seg_2").is_none());
    }
}
