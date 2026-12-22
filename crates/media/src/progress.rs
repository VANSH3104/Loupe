//! Real-time FFmpeg progress (`-progress pipe:1`) for every export path.

use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ExportProgress {
    /// Export job id or stream session id the event belongs to.
    pub job_id: String,
    /// "encoding", "finalizing" (input done, muxing) or "done".
    pub phase: String,
    /// 0..=100.
    pub percent: f64,
    pub frame: u64,
    pub total_frames: u64,
    pub out_time_sec: f64,
    pub speed: Option<f64>,
}

pub type ProgressFn = Arc<dyn Fn(ExportProgress) + Send + Sync>;

#[derive(Debug, Clone)]
pub(crate) struct ProgressTarget {
    pub job_id: String,
    pub total_frames: u64,
    pub total_duration_sec: f64,
}

/// Arguments that make FFmpeg write machine readable progress to stdout.
pub(crate) const PROGRESS_ARGS: [&str; 3] = ["-nostats", "-progress", "pipe:1"];

/// Accumulates `key=value` lines; returns an event at the end of each progress block.
#[derive(Default)]
pub(crate) struct ProgressParser {
    frame: u64,
    out_time_sec: f64,
    speed: Option<f64>,
}

impl ProgressParser {
    pub(crate) fn feed(&mut self, line: &str, target: &ProgressTarget) -> Option<ExportProgress> {
        let (key, value) = line.trim().split_once('=')?;
        let value = value.trim();
        match key {
            "frame" => self.frame = value.parse().unwrap_or(self.frame),
            "out_time_us" => {
                if let Ok(us) = value.parse::<i64>() {
                    self.out_time_sec = (us.max(0) as f64) / 1_000_000.0;
                }
            }
            "speed" => self.speed = value.trim_end_matches('x').trim().parse().ok(),
            "progress" => {
                // Video exports count frames; audio-only exports have no frames.
                let fraction = if target.total_frames > 0 {
                    self.frame as f64 / target.total_frames as f64
                } else if target.total_duration_sec > 0.0 {
                    self.out_time_sec / target.total_duration_sec
                } else {
                    0.0
                };
                return Some(ExportProgress {
                    job_id: target.job_id.clone(),
                    phase: if value == "end" { "finalizing" } else { "encoding" }.to_string(),
                    // 100 is reserved for the "done" event, after the file is in place.
                    percent: (fraction * 100.0).clamp(0.0, 99.0),
                    frame: self.frame,
                    total_frames: target.total_frames,
                    out_time_sec: self.out_time_sec,
                    speed: self.speed,
                });
            }
            _ => {}
        }
        None
    }
}

pub(crate) fn event(target: &ProgressTarget, phase: &str, percent: f64) -> ExportProgress {
    ExportProgress {
        job_id: target.job_id.clone(),
        phase: phase.to_string(),
        percent,
        frame: target.total_frames,
        total_frames: target.total_frames,
        out_time_sec: target.total_duration_sec,
        speed: None,
    }
}

/// Drops events that would move progress backwards. The reader thread can deliver a late
/// "encoding" block after the caller has already announced "finalizing".
pub(crate) fn monotonic(callback: ProgressFn) -> ProgressFn {
    let last = std::sync::Mutex::new((0.0_f64, false));
    Arc::new(move |event: ExportProgress| {
        let mut last = last.lock().unwrap_or_else(|p| p.into_inner());
        if event.percent < last.0 || (last.1 && event.phase == "encoding") {
            return;
        }
        *last = (event.percent, event.phase != "encoding");
        // Called under the lock, so events reach the listener in order.
        callback(event);
    })
}

/// Drains FFmpeg's progress stdout on its own thread.
pub(crate) fn spawn_progress_reader<R: Read + Send + 'static>(
    stdout: R,
    target: ProgressTarget,
    on_progress: Option<ProgressFn>,
) -> JoinHandle<()> {
    std::thread::spawn(move || {
        let mut parser = ProgressParser::default();
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            if let (Some(ev), Some(cb)) = (parser.feed(&line, &target), on_progress.as_ref()) {
                cb(ev);
            }
        }
    })
}

/// Keeps the last part of FFmpeg's stderr for error messages.
pub(crate) fn spawn_stderr_reader<R: Read + Send + 'static>(stderr: R) -> JoinHandle<String> {
    std::thread::spawn(move || {
        let mut tail = std::collections::VecDeque::new();
        for line in BufReader::new(stderr).split(b'\n') {
            let Ok(line) = line else { break };
            tail.push_back(String::from_utf8_lossy(&line).into_owned());
            if tail.len() > 40 {
                tail.pop_front();
            }
        }
        tail.into_iter().collect::<Vec<_>>().join("\n")
    })
}

pub(crate) enum RunError {
    Cancelled,
    Failed(String),
}

/// Runs a prepared FFmpeg command (which already carries `PROGRESS_ARGS`), reporting progress
/// and killing the process as soon as `cancel` is set.
pub(crate) fn run_with_progress(
    mut cmd: Command,
    target: ProgressTarget,
    cancel: &AtomicBool,
    on_progress: Option<ProgressFn>,
) -> Result<(), RunError> {
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child: Child = cmd
        .spawn()
        .map_err(|e| RunError::Failed(format!("Failed to spawn FFmpeg: {}", e)))?;
    let reader = child
        .stdout
        .take()
        .map(|out| spawn_progress_reader(out, target, on_progress));
    let errors = child.stderr.take().map(spawn_stderr_reader);

    let outcome = loop {
        if cancel.load(Ordering::SeqCst) {
            let _ = child.kill();
            let _ = child.wait();
            break Err(RunError::Cancelled);
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(30)),
            Err(e) => break Err(RunError::Failed(format!("Error waiting for FFmpeg: {}", e))),
        }
    };
    if let Some(r) = reader {
        let _ = r.join();
    }
    let stderr = errors.and_then(|h| h.join().ok()).unwrap_or_default();
    let status = outcome?;
    if status.success() {
        Ok(())
    } else {
        Err(RunError::Failed(format!(
            "FFmpeg exited with status {}:\n{}",
            status,
            stderr.trim()
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_progress_blocks_into_percentages() {
        let target = ProgressTarget { job_id: "j".into(), total_frames: 200, total_duration_sec: 10.0 };
        let mut p = ProgressParser::default();
        assert!(p.feed("frame=50", &target).is_none());
        assert!(p.feed("out_time_us=9000000", &target).is_none());
        assert!(p.feed("speed= 2.5x", &target).is_none());
        let ev = p.feed("progress=continue", &target).unwrap();
        assert_eq!((ev.frame, ev.percent, ev.speed), (50, 25.0, Some(2.5)));
        assert_eq!(ev.phase, "encoding");
        p.feed("frame=200", &target);
        let end = p.feed("progress=end", &target).unwrap();
        assert_eq!((end.phase.as_str(), end.percent), ("finalizing", 99.0));

        // Audio only: no frames, so the output time drives the percentage.
        let audio = ProgressTarget { job_id: "a".into(), total_frames: 0, total_duration_sec: 8.0 };
        let mut p = ProgressParser::default();
        p.feed("out_time_us=4000000", &audio);
        assert_eq!(p.feed("progress=continue", &audio).unwrap().percent, 50.0);
    }
}
