use crate::captions::types::{CaptionLine, CaptionTrack};
use crate::timeline::TextOverlay;

fn format_srt_ts(seconds: f64) -> String {
    let clamped = seconds.max(0.0);
    let total_ms = (clamped * 1000.0).round() as u64;
    let ms = total_ms % 1000;
    let total_s = total_ms / 1000;
    let s = total_s % 60;
    let total_m = total_s / 60;
    let m = total_m % 60;
    let h = total_m / 60;
    format!("{h:02}:{m:02}:{s:02},{ms:03}")
}

fn format_vtt_ts(seconds: f64) -> String {
    let clamped = seconds.max(0.0);
    let total_ms = (clamped * 1000.0).round() as u64;
    let ms = total_ms % 1000;
    let total_s = total_ms / 1000;
    let s = total_s % 60;
    let total_m = total_s / 60;
    let m = total_m % 60;
    let h = total_m / 60;
    format!("{h:02}:{m:02}:{s:02}.{ms:03}")
}

fn sanitize_monotonic_lines(lines: &[CaptionLine]) -> Vec<CaptionLine> {
    let mut sorted = lines.to_vec();
    sorted.sort_by(|a, b| a.start.total_cmp(&b.start).then(a.end.total_cmp(&b.end)));
    let mut prev_end = 0.0_f64;
    for line in &mut sorted {
        if line.start < prev_end {
            line.start = prev_end;
        }
        if line.end <= line.start {
            line.end = line.start + 0.05;
        }
        prev_end = line.end;
    }
    sorted
}

/// Exports a `CaptionTrack` to SubRip (`.srt`) format with monotonic non-overlapping timestamps.
pub fn export_srt(track: &CaptionTrack) -> String {
    let lines = sanitize_monotonic_lines(&track.lines);
    let mut out = String::new();
    for (idx, line) in lines.iter().enumerate() {
        if idx > 0 {
            out.push('\n');
        }
        out.push_str(&format!(
            "{}\n{} --> {}\n{}\n",
            idx + 1,
            format_srt_ts(line.start),
            format_srt_ts(line.end),
            line.text.trim()
        ));
    }
    out
}

/// Exports a `CaptionTrack` to WebVTT (`.vtt`) format.
pub fn export_vtt(track: &CaptionTrack) -> String {
    let lines = sanitize_monotonic_lines(&track.lines);
    let mut out = String::from("WEBVTT\n\n");
    for (idx, line) in lines.iter().enumerate() {
        if idx > 0 {
            out.push('\n');
        }
        out.push_str(&format!(
            "{} --> {}\n{}\n",
            format_vtt_ts(line.start),
            format_vtt_ts(line.end),
            line.text.trim()
        ));
    }
    out
}

/// Burn-in path: converts caption lines into normal `TextOverlay` items on `Timeline`
/// using the track's `style_preset` (plus optional bilingual line 2).
pub fn burn_in_text_overlays(
    track: &CaptionTrack,
    secondary_track: Option<&CaptionTrack>,
) -> Vec<TextOverlay> {
    track
        .lines
        .iter()
        .enumerate()
        .map(|(idx, line)| {
            let text = if let Some(sec) = secondary_track {
                if let Some(sec_line) = sec.lines.iter().find(|l| l.sentence_id == line.sentence_id) {
                    format!("{}\n{}", line.text, sec_line.text)
                } else {
                    line.text.clone()
                }
            } else {
                line.text.clone()
            };
            TextOverlay {
                id: format!("cap_{}_{}_{}", track.language, line.sentence_id, idx),
                target_segment_id: format!("sentence_{}", line.sentence_id),
                text,
                position: "bottom".into(),
                style: Some(track.style_preset.clone()),
            }
        })
        .collect()
}
