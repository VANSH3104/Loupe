use crate::decode::find_ffmpeg_path;
use crate::probe::probe_file;
use serde::{Deserialize, Serialize};
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct QcTimeRange {
    pub start: f64,
    pub end: f64,
    pub duration: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct QcIssue {
    pub code: String,
    pub severity: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaQcReport {
    pub passed: bool,
    pub file_path: String,
    pub duration_sec: f64,
    pub size_bytes: u64,
    pub integrated_lufs: Option<f64>,
    pub true_peak_dbtp: Option<f64>,
    pub lra: Option<f64>,
    pub black_ranges: Vec<QcTimeRange>,
    pub freeze_ranges: Vec<QcTimeRange>,
    pub silence_ranges: Vec<QcTimeRange>,
    pub issues: Vec<QcIssue>,
}

fn parse_leading_f64(text: &str) -> Option<f64> {
    let trimmed = text.trim_start();
    let end = trimmed
        .find(|c: char| !(c.is_ascii_digit() || matches!(c, '.' | '-' | '+' | 'e' | 'E')))
        .unwrap_or(trimmed.len());
    if end == 0 {
        return None;
    }
    let val: f64 = trimmed[..end].parse().ok()?;
    if val.is_finite() {
        Some(val)
    } else {
        None
    }
}

/// Parses integrated loudness (`I:`), true peak (`Peak:`), and loudness range (`LRA:`)
/// from FFmpeg `ebur128=peak=true` or `loudnorm` stderr output.
pub fn parse_ebur128_summary(stderr: &str) -> (Option<f64>, Option<f64>, Option<f64>) {
    let mut integrated_lufs = None;
    let mut true_peak_dbtp = None;
    let mut lra = None;

    for raw_line in stderr.lines() {
        let line = raw_line.trim();
        if let Some(rest) = line.strip_prefix("I:") {
            if let Some(val) = parse_leading_f64(rest) {
                integrated_lufs = Some(val);
            }
        } else if let Some(rest) = line.strip_prefix("Peak:") {
            if let Some(val) = parse_leading_f64(rest) {
                true_peak_dbtp = Some(val);
            }
        } else if let Some(rest) = line.strip_prefix("LRA:") {
            if let Some(val) = parse_leading_f64(rest) {
                lra = Some(val);
            }
        } else if let Some(rest) = line.strip_prefix("Input Integrated:") {
            if integrated_lufs.is_none() {
                integrated_lufs = parse_leading_f64(rest);
            }
        } else if let Some(rest) = line.strip_prefix("Input True Peak:") {
            if true_peak_dbtp.is_none() {
                true_peak_dbtp = parse_leading_f64(rest);
            }
        } else if let Some(rest) = line.strip_prefix("Input LRA:") {
            if lra.is_none() {
                lra = parse_leading_f64(rest);
            }
        }
    }

    (integrated_lufs, true_peak_dbtp, lra)
}

/// Parses `{prefix}_start` and `{prefix}_end` time ranges from FFmpeg filter stderr logs
/// (e.g. `black`, `freeze`, `silence`).
pub fn parse_detect_ranges(stderr: &str, prefix: &str) -> Vec<QcTimeRange> {
    let start_key = format!("{}_start:", prefix);
    let end_key = format!("{}_end:", prefix);
    let mut ranges = Vec::new();
    let mut pending_start: Option<f64> = None;

    for line in stderr.lines() {
        if let Some(idx) = line.find(&start_key) {
            let rest = &line[idx + start_key.len()..];
            if let Some(start) = parse_leading_f64(rest) {
                pending_start = Some(start);
            }
        }
        if let Some(idx) = line.find(&end_key) {
            let rest = &line[idx + end_key.len()..];
            if let Some(end) = parse_leading_f64(rest) {
                if let Some(start) = pending_start.take() {
                    ranges.push(QcTimeRange {
                        start,
                        end,
                        duration: (end - start).max(0.0),
                    });
                }
            }
        }
    }

    ranges
}

pub fn evaluate_qc_issues(
    integrated_lufs: Option<f64>,
    true_peak_dbtp: Option<f64>,
    target_lufs: Option<f64>,
    black_ranges: &[QcTimeRange],
    freeze_ranges: &[QcTimeRange],
    silence_ranges: &[QcTimeRange],
) -> Vec<QcIssue> {
    let mut issues = Vec::new();
    let target = target_lufs.unwrap_or(-14.0);

    if let Some(tp) = true_peak_dbtp {
        if tp > -0.5 {
            issues.push(QcIssue {
                code: "TRUE_PEAK_CLIPPING".to_string(),
                severity: "error".to_string(),
                message: format!("True peak ({:.2} dBTP) exceeds -0.5 dBTP ceiling", tp),
            });
        }
    }

    if let Some(lufs) = integrated_lufs {
        if (lufs - target).abs() > 3.5 {
            issues.push(QcIssue {
                code: "LOUDNESS_OUT_OF_RANGE".to_string(),
                severity: "warning".to_string(),
                message: format!(
                    "Integrated loudness ({:.1} LUFS) deviates more than 3.5 LU from target ({:.1} LUFS)",
                    lufs, target
                ),
            });
        }
    }

    if !black_ranges.is_empty() {
        let total_black: f64 = black_ranges.iter().map(|r| r.duration).sum();
        issues.push(QcIssue {
            code: "BLACK_FRAMES_DETECTED".to_string(),
            severity: "warning".to_string(),
            message: format!(
                "Detected {} black frame segment(s) totaling {:.2}s",
                black_ranges.len(),
                total_black
            ),
        });
    }

    if !freeze_ranges.is_empty() {
        let total_freeze: f64 = freeze_ranges.iter().map(|r| r.duration).sum();
        issues.push(QcIssue {
            code: "FROZEN_FRAMES_DETECTED".to_string(),
            severity: "warning".to_string(),
            message: format!(
                "Detected {} frozen frame segment(s) totaling {:.2}s",
                freeze_ranges.len(),
                total_freeze
            ),
        });
    }

    if !silence_ranges.is_empty() {
        let total_silence: f64 = silence_ranges.iter().map(|r| r.duration).sum();
        issues.push(QcIssue {
            code: "SILENCE_DETECTED".to_string(),
            severity: "warning".to_string(),
            message: format!(
                "Detected {} silence segment(s) totaling {:.2}s",
                silence_ranges.len(),
                total_silence
            ),
        });
    }

    issues
}

/// Runs automated quality control (loudness, true peak, black frames, frozen frames, silence)
/// on a media file using FFprobe and FFmpeg filter passes.
pub fn run_media_qc(file_path: &str, target_lufs: Option<f64>) -> Result<MediaQcReport, String> {
    let meta = probe_file(file_path)?;
    let ffmpeg = find_ffmpeg_path().ok_or_else(|| {
        "FFmpeg executable not found on host. Install FFmpeg (e.g. brew install ffmpeg) or set FFMPEG_PATH."
            .to_string()
    })?;

    let mut black_ranges = Vec::new();
    let mut freeze_ranges = Vec::new();
    if meta.has_video {
        let output = Command::new(&ffmpeg)
            .arg("-hide_banner")
            .arg("-nostats")
            .arg("-i")
            .arg(file_path)
            .arg("-vf")
            .arg("blackdetect=d=0.4:pix_th=0.08,freezedetect=n=0.002:d=1.5")
            .arg("-an")
            .arg("-f")
            .arg("null")
            .arg("-")
            .output()
            .map_err(|e| format!("Failed to run FFmpeg video QC pass: {}", e))?;

        let stderr = String::from_utf8_lossy(&output.stderr);
        if !output.status.success() {
            return Err(format!("FFmpeg video QC pass failed: {}", stderr));
        }
        black_ranges = parse_detect_ranges(&stderr, "black");
        freeze_ranges = parse_detect_ranges(&stderr, "freeze");
    }

    let mut integrated_lufs = None;
    let mut true_peak_dbtp = None;
    let mut lra = None;
    let mut silence_ranges = Vec::new();
    if meta.has_audio {
        let output = Command::new(&ffmpeg)
            .arg("-hide_banner")
            .arg("-nostats")
            .arg("-i")
            .arg(file_path)
            .arg("-af")
            .arg("ebur128=peak=true,silencedetect=n=-45dB:d=1.5")
            .arg("-vn")
            .arg("-f")
            .arg("null")
            .arg("-")
            .output()
            .map_err(|e| format!("Failed to run FFmpeg audio QC pass: {}", e))?;

        let stderr = String::from_utf8_lossy(&output.stderr);
        if !output.status.success() {
            return Err(format!("FFmpeg audio QC pass failed: {}", stderr));
        }
        let (i, tp, range) = parse_ebur128_summary(&stderr);
        integrated_lufs = i;
        true_peak_dbtp = tp;
        lra = range;
        silence_ranges = parse_detect_ranges(&stderr, "silence");
    }

    let issues = evaluate_qc_issues(
        integrated_lufs,
        true_peak_dbtp,
        target_lufs,
        &black_ranges,
        &freeze_ranges,
        &silence_ranges,
    );
    let passed = !issues.iter().any(|issue| issue.severity == "error");

    Ok(MediaQcReport {
        passed,
        file_path: file_path.to_string(),
        duration_sec: meta.duration,
        size_bytes: meta.size_bytes,
        integrated_lufs,
        true_peak_dbtp,
        lra,
        black_ranges,
        freeze_ranges,
        silence_ranges,
        issues,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_ebur128_summary() {
        let stderr = r#"
[Parsed_ebur128_0 @ 0x7f9a] t: 1.0  M: -18.0 S: -18.0     I: -18.0 LUFS       LRA:   0.0 LU  FTPK: -2.0 dBFS  TPK: -2.0 dBFS
[Parsed_ebur128_0 @ 0x7f9a] Summary:

  Integrated loudness:
    I:         -15.4 LUFS
    Threshold: -25.8 LUFS

  Loudness range:
    LRA:         6.2 LU
    Threshold: -35.8 LUFS
    LRA low:   -18.9 LUFS
    LRA high:  -12.7 LUFS

  True peak:
    Peak:       -0.8 dBFS
"#;
        let (lufs, tp, lra) = parse_ebur128_summary(stderr);
        assert_eq!(lufs, Some(-15.4));
        assert_eq!(tp, Some(-0.8));
        assert_eq!(lra, Some(6.2));
    }

    #[test]
    fn test_parse_ebur128_summary_handles_non_finite() {
        let stderr = r#"
  Integrated loudness:
    I:         -inf LUFS
  Loudness range:
    LRA:         0.0 LU
  True peak:
    Peak:       -inf dBFS
"#;
        let (lufs, tp, lra) = parse_ebur128_summary(stderr);
        assert_eq!(lufs, None);
        assert_eq!(tp, None);
        assert_eq!(lra, Some(0.0));
    }

    #[test]
    fn test_parse_detect_ranges_black_freeze_silence() {
        let video_stderr = r#"
[blackdetect @ 0x1] black_start:0 black_end:0.84 black_duration:0.84
[blackdetect @ 0x1] black_start:10.5 black_end:11.25 black_duration:0.75
[lavfi.freezedetect @ 0x2] lavfi.freezedetect.freeze_start: 3.0
[lavfi.freezedetect @ 0x2] lavfi.freezedetect.freeze_duration: 2.25
[lavfi.freezedetect @ 0x2] lavfi.freezedetect.freeze_end: 5.25
"#;
        let black = parse_detect_ranges(video_stderr, "black");
        assert_eq!(black.len(), 2);
        assert!((black[0].start - 0.0).abs() < 1e-6);
        assert!((black[0].end - 0.84).abs() < 1e-6);
        assert!((black[0].duration - 0.84).abs() < 1e-6);
        assert!((black[1].start - 10.5).abs() < 1e-6);
        assert!((black[1].end - 11.25).abs() < 1e-6);

        let freeze = parse_detect_ranges(video_stderr, "freeze");
        assert_eq!(freeze.len(), 1);
        assert!((freeze[0].start - 3.0).abs() < 1e-6);
        assert!((freeze[0].end - 5.25).abs() < 1e-6);
        assert!((freeze[0].duration - 2.25).abs() < 1e-6);

        let audio_stderr = r#"
[silencedetect @ 0x3] silence_start: 1.5
[silencedetect @ 0x3] silence_end: 4.0 | silence_duration: 2.5
"#;
        let silence = parse_detect_ranges(audio_stderr, "silence");
        assert_eq!(silence.len(), 1);
        assert!((silence[0].start - 1.5).abs() < 1e-6);
        assert!((silence[0].end - 4.0).abs() < 1e-6);
        assert!((silence[0].duration - 2.5).abs() < 1e-6);
    }

    #[test]
    fn test_evaluate_qc_issues_pass_and_fail() {
        let clean = evaluate_qc_issues(Some(-14.2), Some(-1.2), Some(-14.0), &[], &[], &[]);
        assert!(clean.is_empty());

        let black = vec![QcTimeRange {
            start: 0.0,
            end: 1.0,
            duration: 1.0,
        }];
        let freeze = vec![QcTimeRange {
            start: 2.0,
            end: 4.0,
            duration: 2.0,
        }];
        let issues = evaluate_qc_issues(Some(-20.0), Some(-0.1), Some(-14.0), &black, &freeze, &[]);
        let codes: Vec<&str> = issues.iter().map(|i| i.code.as_str()).collect();
        assert!(codes.contains(&"TRUE_PEAK_CLIPPING"));
        assert!(codes.contains(&"LOUDNESS_OUT_OF_RANGE"));
        assert!(codes.contains(&"BLACK_FRAMES_DETECTED"));
        assert!(codes.contains(&"FROZEN_FRAMES_DETECTED"));
        assert!(issues.iter().any(|i| i.severity == "error"));
    }
}
