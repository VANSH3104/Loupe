use crate::captions::layout::layout_for_language;
use crate::captions::types::{Sentence, Word};
use serde::{Deserialize, Serialize};

/// Pure configuration for sentence & display-line segmentation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SegmenterConfig {
    pub max_chars_per_line: usize,
    pub max_lines: usize,
    pub max_line_duration_sec: f64,
    pub min_line_duration_sec: f64,
    pub pause_threshold_sec: f64,
}

impl Default for SegmenterConfig {
    fn default() -> Self {
        Self {
            max_chars_per_line: 42,
            max_lines: 2,
            max_line_duration_sec: 6.0,
            min_line_duration_sec: 0.8,
            pause_threshold_sec: 0.65,
        }
    }
}

impl SegmenterConfig {
    /// Derives a config tuned for a target BCP-47 language (e.g. lower max chars for CJK).
    pub fn for_language(language: &str) -> Self {
        let layout = layout_for_language(language);
        Self {
            max_chars_per_line: layout.max_chars_per_line,
            ..Self::default()
        }
    }
}

const CONJUNCTIONS: &[&str] = &[
    "and", "but", "or", "so", "because", "while", "when", "if", "that", "which", "then",
];

fn ends_sentence(token: &str) -> bool {
    let t = token.trim();
    t.ends_with('.')
        || t.ends_with('!')
        || t.ends_with('?')
        || t.ends_with('。')
        || t.ends_with('！')
        || t.ends_with('？')
        || t.ends_with('।')
}

fn ends_clause(token: &str) -> bool {
    let t = token.trim();
    t.ends_with(',')
        || t.ends_with(';')
        || t.ends_with(':')
        || t.ends_with('、')
        || t.ends_with('，')
}

/// Groups timed words into stable `Sentence` units by punctuation or pause > `pause_threshold_sec`.
pub fn segment_words_into_sentences(
    words: &[Word],
    cfg: &SegmenterConfig,
    starting_id: u64,
) -> Vec<Sentence> {
    if words.is_empty() {
        return Vec::new();
    }

    let mut sentences: Vec<Sentence> = Vec::new();
    let mut bucket: Vec<Word> = Vec::new();
    let mut next_id = starting_id.max(1);

    for (idx, word) in words.iter().enumerate() {
        if let Some(prev) = bucket.last() {
            let pause = word.start - prev.end;
            if pause > cfg.pause_threshold_sec {
                sentences.push(Sentence {
                    id: next_id,
                    start: bucket.first().unwrap().start,
                    end: bucket.last().unwrap().end.max(bucket.first().unwrap().start + 0.05),
                    words: std::mem::take(&mut bucket),
                    speaker: None,
                    language: None,
                });
                next_id += 1;
            }
        }

        bucket.push(word.clone());

        let is_last = idx + 1 == words.len();
        if ends_sentence(&word.text) || is_last {
            sentences.push(Sentence {
                id: next_id,
                start: bucket.first().unwrap().start,
                end: bucket.last().unwrap().end.max(bucket.first().unwrap().start + 0.05),
                words: std::mem::take(&mut bucket),
                speaker: None,
                language: None,
            });
            next_id += 1;
        }
    }

    sentences
}

/// Splits plain text into 1-or-2 line display blocks, preferring punctuation and
/// conjunctions and preventing 1-word orphan lines when `allow_char_wrap` is false.
pub fn split_text_into_display_lines(
    text: &str,
    max_chars_per_line: usize,
    max_lines: usize,
    allow_char_wrap: bool,
) -> Vec<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let limit = max_chars_per_line.max(6);
    let max_lines = max_lines.max(1);

    if allow_char_wrap && !trimmed.contains(' ') {
        let chars: Vec<char> = trimmed.chars().collect();
        if chars.len() <= limit {
            return vec![trimmed.to_string()];
        }
        let mut lines: Vec<String> = Vec::new();
        let mut start = 0;
        while start < chars.len() {
            let mut end = (start + limit).min(chars.len());
            // Prefer breaking right after CJK punctuation if inside window.
            if end < chars.len() {
                if let Some(rel) = (start..end)
                    .rev()
                    .find(|&i| matches!(chars[i], '、' | '，' | '。' | '！' | '？'))
                {
                    if rel > start + 2 {
                        end = rel + 1;
                    }
                }
            }
            lines.push(chars[start..end].iter().collect());
            start = end;
        }
        // Group into blocks of `max_lines` joined by `\n`.
        return lines
            .chunks(max_lines)
            .map(|c| c.join("\n"))
            .collect();
    }

    let tokens: Vec<&str> = trimmed.split_whitespace().collect();
    if tokens.is_empty() {
        return Vec::new();
    }

    let mut raw_lines: Vec<Vec<&str>> = Vec::new();
    let mut current: Vec<&str> = Vec::new();
    let mut current_len = 0usize;

    for token in tokens {
        let token_len = token.chars().count();
        let next_len = if current.is_empty() {
            token_len
        } else {
            current_len + 1 + token_len
        };

        let should_soft_break = !current.is_empty()
            && current_len >= (limit * 6) / 10
            && (ends_clause(current.last().unwrap())
                || CONJUNCTIONS.contains(&token.to_ascii_lowercase().as_str()));

        if (!current.is_empty() && next_len > limit) || should_soft_break {
            raw_lines.push(std::mem::take(&mut current));
            current.push(token);
            current_len = token_len;
        } else {
            current.push(token);
            current_len = next_len;
        }
    }
    if !current.is_empty() {
        raw_lines.push(current);
    }

    // Prevent 1-word orphan line at the end of a 2-line block by pulling 1 word from previous line.
    if raw_lines.len() >= 2 {
        let last_len = raw_lines.last().unwrap().len();
        let prev_len = raw_lines[raw_lines.len() - 2].len();
        if last_len == 1 && prev_len >= 3 {
            let prev_idx = raw_lines.len() - 2;
            let moved = raw_lines[prev_idx].pop().unwrap();
            raw_lines.last_mut().unwrap().insert(0, moved);
        }
    }

    let joined_lines: Vec<String> = raw_lines.into_iter().map(|l| l.join(" ")).collect();
    joined_lines
        .chunks(max_lines)
        .map(|chunk| chunk.join("\n"))
        .collect()
}

/// Pure function grouping words into display-ready `(text, start, end)` segments
/// respecting `max_line_duration_sec` and `min_line_duration_sec`.
pub fn segment_words_into_lines(
    words: &[Word],
    language: &str,
    cfg: &SegmenterConfig,
) -> Vec<(String, f64, f64)> {
    let layout = layout_for_language(language);
    let sentences = segment_words_into_sentences(words, cfg, 1);
    let mut out: Vec<(String, f64, f64)> = Vec::new();

    for sentence in sentences {
        let blocks = split_text_into_display_lines(
            &sentence.text(),
            cfg.max_chars_per_line.min(layout.max_chars_per_line),
            cfg.max_lines,
            layout.allow_char_wrap,
        );
        if blocks.is_empty() {
            continue;
        }
        let total_chars: usize = blocks
            .iter()
            .map(|b| b.chars().filter(|c| !c.is_whitespace()).count().max(1))
            .sum();
        let dur = (sentence.end - sentence.start).max(cfg.min_line_duration_sec);
        let mut cursor = sentence.start;

        for (idx, block) in blocks.iter().enumerate() {
            let chars = block.chars().filter(|c| !c.is_whitespace()).count().max(1);
            let frac = chars as f64 / total_chars.max(1) as f64;
            let raw_dur = (dur * frac)
                .max(cfg.min_line_duration_sec)
                .min(cfg.max_line_duration_sec);
            let end = if idx + 1 == blocks.len() {
                (cursor + raw_dur).max(sentence.end).min(sentence.start + dur)
            } else {
                (cursor + raw_dur).min(sentence.end)
            };
            out.push((block.clone(), cursor, end.max(cursor + 0.05)));
            cursor = end;
        }
    }

    out
}
