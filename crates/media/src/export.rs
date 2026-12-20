use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use crate::decode::find_ffmpeg_path;
use crate::composition::{prepare_composition_overlays, FlattenedOverlayKind};
use crate::filtergraph::build_composition_filtergraph;
use crate::probe::{find_ffprobe_path, probe_file};
use crate::timeline::{NleTimeline, TrackType};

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

fn update_export_job(job_id: &str, state: ExportJobState, progress: f64, output_path: Option<String>, error: Option<String>) {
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

    for clip in timeline.clips.values() {
        if clip.disabled || clip.muted || muted_tracks.contains(&clip.track_id) {
            continue;
        }
        if let Some(ref path) = clip.file_path {
            if Path::new(path).exists() {
                match clip.clip_type {
                    TrackType::Video => video_clips.push(clip.clone()),
                    TrackType::Audio => audio_clips.push(clip.clone()),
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

    // Sort clips by timeline in
    video_clips.sort_by(|a, b| a.timeline_range.start.partial_cmp(&b.timeline_range.start).unwrap());
    audio_clips.sort_by(|a, b| a.timeline_range.start.partial_cmp(&b.timeline_range.start).unwrap());

    let total_duration = timeline.total_duration().max(0.1);

    let mut cmd = Command::new(&ffmpeg);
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
            prepared_overlays.cleanup_job_temps();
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
                "medium".into(),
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
                #[cfg(target_os = "macos")]
                {
                    let mut vt = vec![
                        "-c:v".into(),
                        "h264_videotoolbox".into(),
                        "-allow_sw".into(),
                        "1".into(),
                        "-pix_fmt".into(),
                        "yuv420p".into(),
                    ];
                    if let Some(bitrate) = settings.video_bitrate_kbps {
                        vt.push("-b:v".into());
                        vt.push(format!("{}k", bitrate));
                    }
                    codec_attempts.push(vt);
                }
                codec_attempts.push(x264);
            }
        }
    }

    let mut last_err = String::from("FFmpeg export failed");
    let mut succeeded = false;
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
            if settings.format == "webm" || settings.codec == "vp9" {
                attempt.arg("-c:a").arg("libopus").arg("-b:a").arg("192k");
            } else {
                attempt.arg("-c:a").arg("aac").arg("-b:a").arg("192k");
            }
        }
        attempt.arg("-t").arg(format!("{:.3}", total_duration));
        attempt.arg(&temp_path);

        let mut child = match attempt.spawn() {
            Ok(c) => c,
            Err(e) => {
                last_err = format!("Failed to spawn FFmpeg timeline export: {}", e);
                continue;
            }
        };

        let mut attempt_ok = false;
        loop {
            if cancel_flag.load(Ordering::SeqCst) {
                let _ = child.kill();
                let _ = child.wait();
                let _ = std::fs::remove_file(&temp_path);
                let msg = format!("Export job '{}' cancelled by user", job_id);
                update_export_job(job_id, ExportJobState::Cancelled, 0.0, None, Some(msg.clone()));
                return Err(msg);
            }
            match child.try_wait() {
                Ok(Some(status)) => {
                    if cancel_flag.load(Ordering::SeqCst) {
                        let _ = std::fs::remove_file(&temp_path);
                        let msg = format!("Export job '{}' cancelled before finalization", job_id);
                        update_export_job(job_id, ExportJobState::Cancelled, 0.0, None, Some(msg.clone()));
                        return Err(msg);
                    }
                    if status.success() {
                        attempt_ok = true;
                    } else {
                        let _ = std::fs::remove_file(&temp_path);
                        last_err = format!("FFmpeg export render failed with exit status: {}", status);
                    }
                    break;
                }
                Ok(None) => std::thread::sleep(std::time::Duration::from_millis(50)),
                Err(e) => {
                    let _ = std::fs::remove_file(&temp_path);
                    last_err = format!("Error waiting for FFmpeg export: {}", e);
                    break;
                }
            }
        }
        if attempt_ok {
            succeeded = true;
            break;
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
    Ok(final_output_path)
}
