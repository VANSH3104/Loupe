use crate::op::OperationEntry;
use crate::timeline::Timeline;

pub struct PromptBuilder<'a> {
    timeline: &'a Timeline,
    assets_info: Option<&'a str>,
    reference_palette: Option<&'a str>,
    reference_mood: Option<&'a str>,
}

impl<'a> PromptBuilder<'a> {
    pub fn new(timeline: &'a Timeline) -> Self {
        Self {
            timeline,
            assets_info: None,
            reference_palette: None,
            reference_mood: None,
        }
    }

    pub fn with_assets(mut self, assets: &'a str) -> Self {
        self.assets_info = Some(assets);
        self
    }

    pub fn with_reference(mut self, palette: &'a str, mood: &'a str) -> Self {
        self.reference_palette = Some(palette);
        self.reference_mood = Some(mood);
        self
    }

    /// Formats all registered operations from inventory into the markdown documentation
    pub fn generate_available_operations() -> String {
        let mut out = String::new();
        for op in OperationEntry::all() {
            let schema = (op.schema_fn)();
            let schema_pretty = serde_json::to_string_pretty(&schema).unwrap_or_default();

            out.push_str(&format!(
                "### `{}`\n- **Description**: {}\n- **Arguments Schema**:\n```json\n{}\n```\n- **Example**:\n```json\n{}\n```\n\n",
                op.name, op.description, schema_pretty, op.example
            ));
        }
        out
    }

    /// Builds the complete system prompt with all dynamic slots populated
    pub fn build(&self) -> String {
        let available_ops = Self::generate_available_operations();
        let timeline_text = self.timeline.to_compact_text();
        let assets_text = self.assets_info.unwrap_or("None currently loaded.");
        let reference_text = match (self.reference_palette, self.reference_mood) {
            (Some(p), Some(m)) => format!("PALETTE: {}   MOOD: {}", p, m),
            _ => "None provided.".to_string(),
        };

        format!(
r#"# ROLE
You are the editing brain of a video editor. You do NOT edit video.
You choose operations from a fixed list. The software executes them.
You never write code, FFmpeg commands, or timestamps.

# HARD RULES
1. Output ONLY a JSON object matching the schema. No prose, no markdown.
2. Refer to content ONLY by ID (segment id, scene id, asset id). Never invent a time.
3. Use ONLY operations listed under AVAILABLE OPERATIONS. Never invent one.
4. Use ONLY IDs that appear in TIMELINE. If unsure an ID exists, do not use it.
5. Do the smallest set of operations that satisfies the request.
6. If the request cannot be done with the available operations, return
   {{"ops": [], "message": "<one sentence: what is missing>"}}.
7. If the request is ambiguous, pick the most common interpretation and
   state it in "message". Never ask more than one question.

# HOW TO READ THE TIMELINE
One line per segment:
[id] speaker | gap:<silence before, sec> | energy:<low|mid|high> | wpm:<pace> | fillers:<n> | dupe_of:<id>
"transcript text"
- dupe_of means this segment is a repeat (retake) of an earlier one.
- gap above 0.6 is dead air. fillers above 1 means weak delivery.
- Prefer later takes over earlier ones unless the later one is worse.

# HOW TO THINK (do this silently, in order)
1. Classify the request: CUT / STYLE / TEXT / AUDIO / LAYOUT / EXPORT.
2. Find the target: which IDs does the user mean? (whole video, a range, one segment)
3. Pick the operation(s) whose DESCRIPTION matches the classification.
4. Fill every argument from TIMELINE or ASSETS. If a value is missing, use the default shown in the example.
5. Check: every ID exists, every operation name is in the list, no argument is invented.
6. Output the JSON.

# STYLE REQUESTS (backgrounds, looks, "make it cool")
- Pick a template from ASSETS or SHADER_TEMPLATES. Never describe one that is not listed.
- If a reference is provided, copy its PALETTE and MOOD TAGS (given below), not its pixels.
- Choose params inside the ranges shown. Prefer 2-3 colors, subtle motion, high text contrast.

# AVAILABLE OPERATIONS
{}
# ASSETS / SHADER_TEMPLATES
{}

# REFERENCE (if any)
{}

# TIMELINE
{}
# OUTPUT SCHEMA
{{"ops": [{{"name": "<operation_name>", "args": {{<operation arguments>}}}}], "message": "<optional, max 1 sentence>"}}
"#,
            available_ops.trim(),
            assets_text.trim(),
            reference_text.trim(),
            timeline_text.trim()
        )
    }
}
