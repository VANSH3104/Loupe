use crate::op::{Inverse, OperationEntry};
use crate::timeline::Timeline;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawOpCall {
    pub name: String,
    pub args: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentResponse {
    pub ops: Vec<RawOpCall>,
    #[serde(default)]
    pub message: Option<String>,
}

pub struct ExecutionResult {
    pub applied_count: usize,
    pub undo_stack: Vec<Inverse>,
    pub message: Option<String>,
}

pub struct Executor;

impl Executor {
    /// Validates all operations in the agent's plan against the timeline.
    /// If ANY operation fails validation, returns the human-readable error text intended for the LLM retry prompt.
    pub fn validate_plan(tl: &Timeline, response: &AgentResponse) -> Result<(), String> {
        for (idx, call) in response.ops.iter().enumerate() {
            let entry = OperationEntry::find(&call.name).ok_or_else(|| {
                format!(
                    "Operation #{} failed: unknown operation '{}'; allowed operations are in AVAILABLE OPERATIONS",
                    idx + 1,
                    call.name
                )
            })?;

            (entry.validate_fn)(tl, &call.args).map_err(|err| {
                format!("Operation #{} ('{}') failed validation: {}", idx + 1, call.name, err)
            })?;
        }
        Ok(())
    }

    /// Atomically applies all operations to the timeline after successful validation.
    /// Returns the undo stack for the entire transaction.
    pub fn apply_plan(tl: &mut Timeline, response: AgentResponse) -> Result<ExecutionResult, String> {
        Self::validate_plan(tl, &response)?;

        let mut undo_stack = Vec::new();
        for call in response.ops {
            let entry = OperationEntry::find(&call.name)
                .ok_or_else(|| format!("Unknown operation '{}'", call.name))?;

            let inverse = (entry.apply_fn)(tl, call.args)?;
            undo_stack.push(inverse);
        }

        Ok(ExecutionResult {
            applied_count: undo_stack.len(),
            undo_stack,
            message: response.message,
        })
    }
}
