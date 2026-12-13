use crate::captions::layout::{layout_for_language, weighted_char_len};
use crate::captions::segmenter::{split_text_into_display_lines, SegmenterConfig};
use crate::captions::types::{CaptionLine, Sentence};

/// Splits a translated sentence into display lines using `Segmenter` rules and
/// distributes `[sentence.start, sentence.end]` proportionally by script-weighted
/// character count, enforcing `min_duration`, no overlaps, and sentence bounds.
pub fn retime_translated_sentence(
    sentence: &Sentence,
    translated_text: &str,
    target_language: &str,
    flagged: bool,
    cfg: &SegmenterConfig,
) -> Vec<CaptionLine> {
    let layout = layout_for_language(target_language);
    let max_chars = cfg.max_chars_per_line.min(layout.max_chars_per_line);
    let blocks = split_text_into_display_lines(
        translated_text,
        max_chars,
        cfg.max_lines,
        layout.allow_char_wrap,
    );

    if blocks.is_empty() {
        return Vec::new();
    }

    let sent_start = sentence.start;
    let sent_end = sentence.end.max(sent_start + 0.1);
    let total_dur = sent_end - sent_start;

    // If total sentence is shorter than min_duration * blocks, collapse into 1 block.
    if blocks.len() == 1 || total_dur < cfg.min_line_duration_sec * (blocks.len() as f64) {
        return vec![CaptionLine {
            sentence_id: sentence.id,
            text: blocks.join("\n"),
            start: sent_start,
            end: sent_end,
            flagged,
        }];
    }

    let weights: Vec<f64> = blocks
        .iter()
        .map(|b| weighted_char_len(b, layout.script))
        .collect();
    let total_weight: f64 = weights.iter().sum::<f64>().max(1.0);

    let mut lines: Vec<CaptionLine> = Vec::with_capacity(blocks.len());
    let mut cursor = sent_start;

    for (idx, (block, w)) in blocks.into_iter().zip(weights.into_iter()).enumerate() {
        let is_last = idx + 1 == lines.capacity();
        let remaining_blocks = (lines.capacity() - 1 - idx) as f64;
        let max_allowed_end = sent_end - remaining_blocks * cfg.min_line_duration_sec;

        let end = if is_last {
            sent_end
        } else {
            let prop = total_dur * (w / total_weight);
            let target = (cursor + prop.max(cfg.min_line_duration_sec)).min(max_allowed_end);
            target.max(cursor + 0.05).min(sent_end)
        };

        lines.push(CaptionLine {
            sentence_id: sentence.id,
            text: block,
            start: cursor,
            end,
            flagged,
        });
        cursor = end;
    }

    lines
}
