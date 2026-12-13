use crate::executor::{AgentResponse, ExecutionResult, Executor};
use crate::prompt::PromptBuilder;
use crate::timeline::Timeline;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TestCase {
    pub name: String,
    pub request: String,
    pub initial_timeline: Timeline,
    pub expected_ops: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvalResult {
    pub test_name: String,
    pub passed: bool,
    pub attempts: usize,
    pub error: Option<String>,
}

/// Simulated agent / LLM client trait for testing the validate/retry loop
pub trait AgentClient {
    fn query(&self, prompt: &str, history: &[String]) -> Result<String, String>;
}

pub struct AgentLoop<'a, C: AgentClient> {
    timeline: &'a mut Timeline,
    client: C,
    max_retries: usize,
}

impl<'a, C: AgentClient> AgentLoop<'a, C> {
    pub fn new(timeline: &'a mut Timeline, client: C) -> Self {
        Self {
            timeline,
            client,
            max_retries: 3,
        }
    }

    /// Runs the request through the LLM with automatic retry on validation errors
    pub fn execute(&mut self, request: &str) -> Result<ExecutionResult, String> {
        let base_prompt = PromptBuilder::new(self.timeline).build();
        let mut history = vec![format!("User Request: {}", request)];

        let mut last_err = String::new();
        for _attempt in 1..=self.max_retries {
            let full_prompt = format!("{}\n\n# CURRENT TASK\n{}", base_prompt, history.join("\n"));
            let raw_response = self.client.query(&full_prompt, &history)?;

            match serde_json::from_str::<AgentResponse>(&raw_response) {
                Ok(agent_resp) => {
                    // Try validating
                    match Executor::validate_plan(self.timeline, &agent_resp) {
                        Ok(()) => {
                            // Apply changes atomically
                            return Executor::apply_plan(self.timeline, agent_resp);
                        }
                        Err(val_err) => {
                            last_err = val_err.clone();
                            // Append failure as feedback for next retry
                            history.push(format!("Assistant: {}", raw_response));
                            history.push(format!("System Error: {}. Please fix the arguments according to TIMELINE.", val_err));
                        }
                    }
                }
                Err(parse_err) => {
                    last_err = format!("Invalid JSON output: {}", parse_err);
                    history.push(format!("Assistant: {}", raw_response));
                    history.push(format!("System Error: Invalid JSON schema: {}. Output ONLY valid JSON matching OUTPUT SCHEMA.", parse_err));
                }
            }
        }

        Err(format!("Agent failed after {} attempts. Last error: {}", self.max_retries, last_err))
    }
}
