use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use crate::decode::find_ffmpeg_path;
use crate::composition::{prepare_composition_overlays, FlattenedOverlayKind, PreparedOverlayBatch};
use crate::filtergraph::build_composition_filtergraph;
use crate::probe::{find_ffprobe_path, probe_file};
use crate::progress::{self, ProgressFn, ProgressTarget, RunError};
use crate::timeline::{NleTimeline, TimelineClip, TrackType};

static JOB_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ExportJobState {
    Running,
    Completed,
    Cancelled,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportJobStatus {
    pub job_id: String,
    pub state: ExportJobState,
    pub progress: f64,
    pub output_path: Option<String>,
    pub error: Option<String>,
}

struct ExportJobEntry {
    cancel_flag: Arc<AtomicBool>,
    status: ExportJobStatus,
}

fn job_registry() -> &'static Mutex<HashMap<String, ExportJobEntry>> {
    static REGISTRY: OnceLock<Mutex<HashMap<String, ExportJobEntry>>> = OnceLock::new();
    REGISTRY.get_or_init(|| Mutex::new(HashMap::new()))
}

fn lock_registry() -> std::sync::MutexGuard<'static, HashMap<String, ExportJobEntry>> {
    job_registry().lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn generate_export_job_id() -> String {
    let seq = JOB_COUNTER.fetch_add(1, Ordering::SeqCst);
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    format!("export_{}_{}", ts, seq)
}

pub fn try_register_export_job(job_id: &str) -> Result<Arc<AtomicBool>, String> {
    if job_id.trim().is_empty() {
        return Err("Export job_id cannot be empty".to_string());
    }
    let mut map = lock_registry();
    if let Some(existing) = map.get(job_id) {
        if existing.status.state == ExportJobState::Running {
            return Err(format!("Export job '{}' is already running", job_id));
        }
    }
    let cancel_flag = Arc::new(AtomicBool::new(false));
    let entry = ExportJobEntry {
        cancel_flag: Arc::clone(&cancel_flag),
        status: ExportJobStatus {
            job_id: job_id.to_string(),
            state: ExportJobState::Running,
            progress: 0.0,
            output_path: None,
            error: None,
        },
    };
    map.insert(job_id.to_string(), entry);
    Ok(cancel_flag)
}

pub fn register_export_job(job_id: &str) -> Arc<AtomicBool> {
    try_register_export_job(job_id).unwrap_or_else(|_| Arc::new(AtomicBool::new(false)))
}

pub(crate) fn update_export_job(job_id: &str, state: ExportJobState, progress: f64, output_path: Option<String>, error: Option<String>) {
    let mut map = lock_registry();
    if let Some(entry) = map.get_mut(job_id) {
        // Terminal states cannot be overwritten
        if entry.status.state != ExportJobState::Running {
            return;
        }
        entry.status.state = state;
        entry.status.progress = progress;
        entry.status.output_path = output_path;
        entry.status.error = error;
    }
}

pub fn cancel_export_job(job_id: &str) -> bool {
    let mut map = lock_registry();
    if let Some(entry) = map.get_mut(job_id) {
        if entry.status.state != ExportJobState::Running {
            return false;
        }
        entry.cancel_flag.store(true, Ordering::SeqCst);
        return true;
    }
    false
}

pub fn remove_export_job(job_id: &str) -> Result<bool, String> {
    let mut map = lock_registry();
    if let Some(entry) = map.get(job_id) {
        if entry.status.state == ExportJobState::Running {
            return Err(format!("Cannot remove running export job '{}'", job_id));
        }
        map.remove(job_id);
        return Ok(true);
    }
    Ok(false)
}

pub fn prune_finished_export_jobs(max_keep_finished: usize) -> usize {
    let mut map = lock_registry();
    let finished_ids: Vec<String> = map
        .iter()
        .filter(|(_, e)| e.status.state != ExportJobState::Running)
        .map(|(k, _)| k.clone())
        .collect();
    if finished_ids.len() <= max_keep_finished {
        return 0;
    }
    let to_remove = finished_ids.len() - max_keep_finished;
    let mut removed = 0;
    for id in finished_ids.into_iter().take(to_remove) {
        if map.remove(&id).is_some() {
            removed += 1;
        }
    }
    removed
}

pub fn get_export_job_status(job_id: &str) -> Option<ExportJobStatus> {
    let map = lock_registry();
    map.get(job_id).map(|e| e.status.clone())
}

pub fn request_export_cancel() {
    let map = lock_registry();
    for entry in map.values() {
        if entry.status.state == ExportJobState::Running {
            entry.cancel_flag.store(true, Ordering::SeqCst);
        }
    }
}

pub(crate) fn expand_output_path(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("~/").or_else(|| trimmed.strip_prefix("~\\")) {
        if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
            return PathBuf::from(home).join(rest);
        }
    } else if trimmed == "~" {
        if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
            return PathBuf::from(home);
        }
    }
    PathBuf::from(trimmed)
}

pub fn build_temp_export_path(output_path: &Path, job_id: &str) -> PathBuf {
    let parent = output_path.parent().unwrap_or_else(|| Path::new("/tmp"));
    let fname = output_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("export.mp4");
    let safe_job: String = job_id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .collect();
    parent.join(format!(".loupe_tmp_{}_{}", safe_job, fname))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FfmpegRuntimeStatus {
    pub available: bool,
    pub ffmpeg_path: Option<String>,
    pub version: Option<String>,
    pub ffprobe_available: bool,
}

pub fn get_ffmpeg_runtime_status() -> FfmpegRuntimeStatus {
    let ffmpeg = find_ffmpeg_path();
    let ffprobe = find_ffprobe_path();
    let version = ffmpeg.as_ref().and_then(|p| {
        Command::new(p)
            .arg("-version")
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .and_then(|s| s.lines().next().map(|l| l.trim().to_string()))
    });

    FfmpegRuntimeStatus {
        available: ffmpeg.is_some(),
        ffmpeg_path: ffmpeg.map(|p| p.to_string_lossy().to_string()),
        version,
        ffprobe_available: ffprobe.is_some(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportOutputValidation {
    pub valid: bool,
    pub file_exists: bool,
    pub file_size_bytes: u64,
    pub has_video: bool,
    pub has_audio: bool,
    pub duration_sec: Option<f64>,
    pub errors: Vec<String>,
}

pub fn validate_exported_output(
    output_path: &str,
    expected_duration: f64,
    expect_video: bool,
    expect_audio: bool,
) -> ExportOutputValidation {
    let p = Path::new(output_path);
    let mut errors = Vec::new();
    let file_exists = p.exists();
    let file_size_bytes = if file_exists {
        std::fs::metadata(p).map(|m| m.len()).unwrap_or(0)
    } else {
        0
    };

    if !file_exists {
        errors.push("Exported output file does not exist".to_string());
    } else if file_size_bytes == 0 {
        errors.push("Exported output file is 0 bytes".to_string());
    }

    let mut has_video = false;
    let mut has_audio = false;
    let mut duration_sec = None;

    if file_exists && file_size_bytes > 0 {
        match probe_file(p) {
            Ok(meta) => {
                has_video = meta.has_video;
                has_audio = meta.has_audio;
                duration_sec = Some(meta.duration);

                if expect_video && !has_video {
                    errors.push("Expected video stream in output, but none found".to_string());
                }
                if expect_audio && !has_audio {
                    errors.push("Expected audio stream in output, but none found".to_string());
                }
                if (meta.duration - expected_duration).abs() > 1.5 {
                    errors.push(format!(
                        "Exported duration ({:.2}s) differs from expected ({:.2}s)",
                        meta.duration, expected_duration
                    ));
                }
            }
            Err(e) => {
                errors.push(format!("FFprobe output verification failed: {}", e));
            }
        }
    }

    ExportOutputValidation {
        valid: errors.is_empty(),
        file_exists,
        file_size_bytes,
        has_video,
        has_audio,
        duration_sec,
        errors,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportSettings {
    pub output_path: String,
    #[serde(default = "default_width")]
    pub width: u32,
    #[serde(default = "default_height")]
    pub height: u32,
    #[serde(default = "default_fps")]
    pub fps: f64,
    pub video_bitrate_kbps: Option<u32>,
    #[serde(default = "default_format")]
    pub format: String,
    #[serde(default = "default_codec")]
    pub codec: String,
    #[serde(default)]
    pub ten_bit: bool,
    #[serde(default)]
    pub audio_bitrate_kbps: Option<u32>,
    /// `Some(false)` forces libx264 where a hardware encoder would be tried (macOS).
    #[serde(default)]
    pub hardware_accel: Option<bool>,
}

/// VideoToolbox arguments for 8-bit H.264 (macOS). It has no CRF mode, so a bitrate is always set.
pub(crate) fn videotoolbox_h264_args(video_bitrate_kbps: u32) -> Vec<String> {
    let kbps = if video_bitrate_kbps > 0 { video_bitrate_kbps } else { 8000 };
    [
        "-c:v", "h264_videotoolbox", "-allow_sw", "1", "-realtime", "false", "-profile:v",
        "high", "-level:v", "5.2", "-pix_fmt", "yuv420p", "-b:v",
    ]
    .iter()
    .map(|s| s.to_string())
    .chain(std::iter::once(format!("{}k", kbps)))
    .collect()
}

fn default_width() -> u32 { 1920 }
fn default_height() -> u32 { 1080 }
fn default_fps() -> f64 { 30.0 }
fn default_format() -> String { "mp4".to_string() }
fn default_codec() -> String { "h264".to_string() }

pub fn render_timeline(
    timeline: &NleTimeline,
    settings: &ExportSettings,
) -> Result<String, String> {
    let job_id = generate_export_job_id();
    render_timeline_job(&job_id, timeline, settings)
}

pub fn render_timeline_job(
    job_id: &str,
    timeline: &NleTimeline,
    settings: &ExportSettings,
) -> Result<String, String> {
    render_timeline_job_with_progress(job_id, timeline, settings, None)
}

/// `render_timeline_job` that reports FFmpeg's progress while encoding and muxing.
pub fn render_timeline_job_with_progress(
    job_id: &str,
    timeline: &NleTimeline,
    settings: &ExportSettings,
    on_progress: Option<ProgressFn>,
) -> Result<String, String> {
    let cancel_flag = try_register_export_job(job_id)?;
    let ffmpeg = match find_ffmpeg_path() {
        Some(p) => p,
        None => {
            let msg = "FFmpeg binary not found. Install ffmpeg or set FFMPEG_PATH.".to_string();
            update_export_job(job_id, ExportJobState::Failed, 0.0, None, Some(msg.clone()));
            return Err(msg);
        }
    };

    // Collect all clips with valid file paths
    let mut video_clips = Vec::new();
    let mut audio_clips = Vec::new();

    let muted_tracks: std::collections::HashSet<_> = timeline
        .tracks
        .iter()
        .filter(|t| t.muted)
        .map(|t| t.id.clone())
        .collect();

    let hidden_tracks: std::collections::HashSet<_> = timeline
        .tracks
        .iter()
        .filter(|t| !t.visible)
        .map(|t| t.id.as_str())
        .collect();
    let soloed_tracks: std::collections::HashSet<_> = timeline
        .tracks
        .iter()
        .filter(|t| t.solo)
        .map(|t| t.id.as_str())
        .collect();
    let with_track_gain = |clip: &TimelineClip| {
        let mut owned = clip.clone();
        owned.volume *= timeline
            .tracks
            .iter()
            .find(|t| t.id == clip.track_id)
            .map_or(1.0, |t| t.volume);
        owned
    };
    let is_audible = |clip: &TimelineClip| {
        !clip.muted
            && !hidden_tracks.contains(clip.track_id.as_str())
            && !muted_tracks.contains(&clip.track_id)
            && (soloed_tracks.is_empty() || soloed_tracks.contains(clip.track_id.as_str()))
    };

    // Sorted so that FFmpeg input order, and therefore overlay order, is deterministic.
    let mut clips: Vec<&TimelineClip> = timeline.clips.values().filter(|c| !c.disabled).collect();
    clips.sort_by(|a, b| a.id.cmp(&b.id));

    let mut audio_probe_cache: std::collections::HashMap<&str, bool> =
        std::collections::HashMap::new();

    for clip in &clips {
        let Some(path) = clip.file_path.as_deref().filter(|p| Path::new(p).exists()) else {
            continue;
        };
        match clip.clip_type {
            TrackType::Video => {
                if !hidden_tracks.contains(clip.track_id.as_str()) {
                    video_clips.push((*clip).clone());
                }
                // A linked audio clip owns this clip's sound, even when the user muted it.
                let has_linked_audio = clips.iter().any(|other| {
                    other.clip_type == TrackType::Audio
                        && (other.linked_clip_id.as_deref() == Some(clip.id.as_str())
                            || clip.linked_clip_id.as_deref() == Some(other.id.as_str()))
                });
                if !has_linked_audio && is_audible(clip) {
                    let has_audio = *audio_probe_cache
                        .entry(path)
                        .or_insert_with(|| probe_file(path).is_ok_and(|meta| meta.has_audio));
                    if has_audio {
                        audio_clips.push(with_track_gain(clip));
                    }
                }
            }
            TrackType::Audio => {
                if is_audible(clip) {
                    audio_clips.push(with_track_gain(clip));
                }
            }
        }
    }

    if video_clips.is_empty() && audio_clips.is_empty() && timeline.overlays.is_empty() {
        let msg = "Timeline contains no valid media clips or creative overlays to export".to_string();
        update_export_job(job_id, ExportJobState::Failed, 0.0, None, Some(msg.clone()));
        return Err(msg);
    }

    // Prepare flattened creative overlays (shape PNG rasterization + image validation)
    let prepared_overlays = match prepare_composition_overlays(&timeline.overlays, None) {
        Ok(batch) => batch,
        Err(msg) => {
            update_export_job(job_id, ExportJobState::Failed, 0.0, None, Some(msg.clone()));
            return Err(msg);
        }
    };
    struct OverlayTempGuard<'a>(&'a PreparedOverlayBatch);
    impl Drop for OverlayTempGuard<'_> {
        fn drop(&mut self) {
            self.0.cleanup_job_temps();
        }
    }
    let _overlays_guard = OverlayTempGuard(&prepared_overlays);

    // Sort clips by timeline in
    video_clips.sort_by(|a, b| a.timeline_range.start.partial_cmp(&b.timeline_range.start).unwrap());
    audio_clips.sort_by(|a, b| a.timeline_range.start.partial_cmp(&b.timeline_range.start).unwrap());

    // Whole frames only: audio and video are both pinned to `total_frames / fps`.
    let fps = if settings.fps.is_finite() && settings.fps > 0.0 { settings.fps } else { 30.0 };
    let total_frames = (timeline.total_duration().max(0.1) * fps).round().max(1.0) as u64;
    let total_duration = total_frames as f64 / fps;

    let mut cmd = Command::new(&ffmpeg);
    cmd.args(progress::PROGRESS_ARGS);
    cmd.arg("-y");

    // Feed inputs: video clips, audio clips, then file-backed flattened overlays (shape PNGs, images)
    for vc in &video_clips {
        cmd.arg("-i").arg(vc.file_path.as_ref().unwrap());
    }
    for ac in &audio_clips {
        cmd.arg("-i").arg(ac.file_path.as_ref().unwrap());
    }
    for prep in &prepared_overlays.items {
        if prep.overlay.kind == FlattenedOverlayKind::Shape
            || prep.overlay.kind == FlattenedOverlayKind::Image
        {
            if let Some(ref asset_path) = prep.asset_path {
                cmd.arg("-loop")
                    .arg("1")
                    .arg("-t")
                    .arg(format!("{:.3}", total_duration))
                    .arg("-i")
                    .arg(asset_path);
            }
        }
    }
    // Feed optional per-clip matte mask inputs (for alphamerge cutout / erase-subject)
    for vc in &video_clips {
        if let Some(ref mask_path) = vc.matte_mask_path {
            if Path::new(mask_path).exists() {
                let lower = mask_path.to_lowercase();
                if lower.ends_with(".png")
                    || lower.ends_with(".jpg")
                    || lower.ends_with(".jpeg")
                    || lower.ends_with(".webp")
                {
                    cmd.arg("-loop")
                        .arg("1")
                        .arg("-t")
                        .arg(format!("{:.3}", total_duration));
                }
                cmd.arg("-i").arg(mask_path);
            }
        }
    }

    let fg = match build_composition_filtergraph(
        &video_clips,
        &audio_clips,
        &prepared_overlays.items,
        settings,
        total_duration,
    ) {
        Ok(fg) => fg,
        Err(msg) => {
            update_export_job(job_id, ExportJobState::Failed, 0.0, None, Some(msg.clone()));
            return Err(msg);
        }
    };

    cmd.arg("-filter_complex").arg(&fg.filter_complex);
    cmd.arg("-map").arg(&fg.video_map);

    let has_audio_stream = fg.audio_map.is_some();
    if let Some(ref a_map) = fg.audio_map {
        cmd.arg("-map").arg(a_map);
    }

    let base_args: Vec<std::ffi::OsString> = cmd.get_args().map(|a| a.to_os_string()).collect();
    let out_path = expand_output_path(&settings.output_path);
    if let Some(parent) = out_path.parent() {
        if !parent.as_os_str().is_empty() {
            if let Err(e) = std::fs::create_dir_all(parent) {
                let msg = format!("Failed to create export directory '{}': {}", parent.display(), e);
                update_export_job(job_id, ExportJobState::Failed, 0.0, None, Some(msg.clone()));
                return Err(msg);
            }
        }
    }
    let final_output_path = out_path.to_string_lossy().to_string();
    let temp_path = build_temp_export_path(&out_path, job_id);

    let mut codec_attempts: Vec<Vec<String>> = Vec::new();
    match settings.codec.as_str() {
        "prores" => {
            codec_attempts.push(vec![
                "-c:v".into(),
                "prores_ks".into(),
                "-profile:v".into(),
                "3".into(),
                "-pix_fmt".into(),
                "yuv422p10le".into(),
            ]);
        }
        "vp9" => {
            let mut vp9 = vec![
                "-c:v".into(),
                "libvpx-vp9".into(),
                "-pix_fmt".into(),
                if settings.ten_bit { "yuv420p10le" } else { "yuv420p" }.into(),
            ];
            if settings.ten_bit {
                vp9.push("-profile:v".into());
                vp9.push("2".into());
            }
            if let Some(bitrate) = settings.video_bitrate_kbps {
                vp9.push("-b:v".into());
                vp9.push(format!("{}k", bitrate));
            } else {
                vp9.push("-crf".into());
                vp9.push("24".into());
                vp9.push("-b:v".into());
                vp9.push("0".into());
            }
            codec_attempts.push(vp9);
        }
        _ => {
            let h264_pix_fmt = if settings.ten_bit { "yuv420p10le" } else { "yuv420p" };
            let mut x264 = vec![
                "-c:v".into(),
                "libx264".into(),
                "-preset".into(),
                "veryfast".into(),
                "-pix_fmt".into(),
                h264_pix_fmt.into(),
            ];
            if let Some(bitrate) = settings.video_bitrate_kbps {
                x264.push("-b:v".into());
                x264.push(format!("{}k", bitrate));
            } else {
                x264.push("-crf".into());
                x264.push("18".into());
            }

            if settings.ten_bit {
                // 10-bit H.264 requires libx264 (yuv420p10le); keep 8-bit hardware as fallback
                codec_attempts.push(x264);
            } else {
                if cfg!(target_os = "macos") && settings.hardware_accel != Some(false) {
                    codec_attempts.push(videotoolbox_h264_args(
                        settings.video_bitrate_kbps.unwrap_or(0),
                    ));
                }
                codec_attempts.push(x264);
            }
        }
    }

    let mut last_err = String::from("FFmpeg export failed");
    let mut succeeded = false;
    let target = ProgressTarget {
        job_id: job_id.to_string(),
        total_frames,
        total_duration_sec: total_duration,
    };
    // Mirror the percentage into the job registry for `get_export_job_status` pollers.
    let on_progress: Option<ProgressFn> = {
        let id = job_id.to_string();
        let inner = on_progress;
        Some(Arc::new(move |ev: progress::ExportProgress| {
            if ev.phase != "done" {
                update_export_job(&id, ExportJobState::Running, ev.percent / 100.0, None, None);
            }
            if let Some(cb) = inner.as_ref() {
                cb(ev);
            }
        }))
    };
    for codec_args in &codec_attempts {
        if cancel_flag.load(Ordering::SeqCst) {
            let msg = format!("Export job '{}' cancelled by user", job_id);
            update_export_job(job_id, ExportJobState::Cancelled, 0.0, None, Some(msg.clone()));
            return Err(msg);
        }

        let _ = std::fs::remove_file(&temp_path);
        let mut attempt = Command::new(&ffmpeg);
        attempt.args(&base_args);
        attempt.args(codec_args);
        if has_audio_stream {
            let audio_kbps = settings.audio_bitrate_kbps.unwrap_or(192).clamp(64, 512);
            let audio_codec = if settings.format == "webm" || settings.codec == "vp9" {
                "libopus"
            } else {
                "aac"
            };
            attempt.arg("-c:a").arg(audio_codec).arg("-b:a").arg(format!("{}k", audio_kbps));
        }
        attempt
            .arg("-fps_mode")
            .arg("cfr")
            .arg("-r")
            .arg(format!("{:.6}", fps))
            .arg("-frames:v")
            .arg(total_frames.to_string());
        attempt.arg("-t").arg(format!("{:.6}", total_duration));
        attempt.arg(&temp_path);

        match progress::run_with_progress(attempt, target.clone(), &cancel_flag, on_progress.clone()) {
            Ok(()) if !cancel_flag.load(Ordering::SeqCst) => {
                succeeded = true;
                break;
            }
            Ok(()) | Err(RunError::Cancelled) => {
                let _ = std::fs::remove_file(&temp_path);
                let msg = format!("Export job '{}' cancelled by user", job_id);
                update_export_job(job_id, ExportJobState::Cancelled, 0.0, None, Some(msg.clone()));
                return Err(msg);
            }
            Err(RunError::Failed(err)) => {
                let _ = std::fs::remove_file(&temp_path);
                last_err = format!("FFmpeg export render failed: {}", err);
            }
        }
    }

    if !succeeded {
        update_export_job(job_id, ExportJobState::Failed, 0.0, None, Some(last_err.clone()));
        return Err(last_err);
    }

    if let Err(e) = std::fs::rename(&temp_path, &out_path) {
        let _ = std::fs::remove_file(&temp_path);
        let msg = format!("Failed to finalize export file: {}", e);
        update_export_job(job_id, ExportJobState::Failed, 0.0, None, Some(msg.clone()));
        return Err(msg);
    }

    update_export_job(
        job_id,
        ExportJobState::Completed,
        1.0,
        Some(final_output_path.clone()),
        None,
    );
    if let Some(cb) = on_progress.as_ref() {
        cb(progress::event(&target, "done", 100.0));
    }
    Ok(final_output_path)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// VideoToolbox only exists on macOS, so its arguments are checked here on every platform.
    #[test]
    fn videotoolbox_args_always_set_a_bitrate_and_no_crf() {
        let args = videotoolbox_h264_args(12_000);
        let value = |flag: &str| args.iter().position(|a| a == flag).map(|i| args[i + 1].clone());
        assert_eq!(value("-c:v").as_deref(), Some("h264_videotoolbox"));
        assert_eq!(value("-pix_fmt").as_deref(), Some("yuv420p"));
        assert_eq!(value("-b:v").as_deref(), Some("12000k"));
        assert_eq!(value("-allow_sw").as_deref(), Some("1"));
        assert!(!args.iter().any(|a| a == "-crf"));
        assert_eq!(videotoolbox_h264_args(0).last().map(String::as_str), Some("8000k"));
    }
}
