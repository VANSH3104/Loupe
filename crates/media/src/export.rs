use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use crate::decode::find_ffmpeg_path;
use crate::filtergraph::build_filtergraph;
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

pub fn generate_export_job_id() -> String {
    let seq = JOB_COUNTER.fetch_add(1, Ordering::SeqCst);
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    format!("export_{}_{}", ts, seq)
}

pub fn register_export_job(job_id: &str) -> Arc<AtomicBool> {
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
    if let Ok(mut map) = job_registry().lock() {
        map.insert(job_id.to_string(), entry);
    }
    cancel_flag
}

fn update_export_job(job_id: &str, state: ExportJobState, progress: f64, output_path: Option<String>, error: Option<String>) {
    if let Ok(mut map) = job_registry().lock() {
        if let Some(entry) = map.get_mut(job_id) {
            entry.status.state = state;
            entry.status.progress = progress;
            entry.status.output_path = output_path;
            entry.status.error = error;
        }
    }
}

pub fn cancel_export_job(job_id: &str) -> bool {
    if let Ok(mut map) = job_registry().lock() {
        if let Some(entry) = map.get_mut(job_id) {
            entry.cancel_flag.store(true, Ordering::SeqCst);
            return true;
        }
    }
    false
}

pub fn get_export_job_status(job_id: &str) -> Option<ExportJobStatus> {
    job_registry()
        .lock()
        .ok()
        .and_then(|map| map.get(job_id).map(|e| e.status.clone()))
}

pub fn request_export_cancel() {
    if let Ok(map) = job_registry().lock() {
        for entry in map.values() {
            entry.cancel_flag.store(true, Ordering::SeqCst);
        }
    }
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
    parent.join(format!(".filmcraft_tmp_{}_{}", safe_job, fname))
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
    let cancel_flag = register_export_job(job_id);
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

    if video_clips.is_empty() && audio_clips.is_empty() {
        return Err("Timeline contains no valid media clips to export".to_string());
    }

    // Sort clips by timeline in
    video_clips.sort_by(|a, b| a.timeline_range.start.partial_cmp(&b.timeline_range.start).unwrap());
    audio_clips.sort_by(|a, b| a.timeline_range.start.partial_cmp(&b.timeline_range.start).unwrap());

    let mut cmd = Command::new(&ffmpeg);
    cmd.arg("-y");

    // Feed inputs
    for vc in &video_clips {
        cmd.arg("-i").arg(vc.file_path.as_ref().unwrap());
    }
    for ac in &audio_clips {
        cmd.arg("-i").arg(ac.file_path.as_ref().unwrap());
    }

    let total_duration = timeline.total_duration().max(0.1);
    let fg = build_filtergraph(&video_clips, &audio_clips, settings, total_duration)?;

    cmd.arg("-filter_complex").arg(&fg.filter_complex);
    cmd.arg("-map").arg(&fg.video_map);

    let has_audio_stream = fg.audio_map.is_some();
    if let Some(ref a_map) = fg.audio_map {
        cmd.arg("-map").arg(a_map);
    }

    // Set codecs and output flags
    match settings.codec.as_str() {
        "prores" => {
            cmd.arg("-c:v").arg("prores_ks").arg("-profile:v").arg("3");
        }
        "vp9" => {
            cmd.arg("-c:v").arg("libvpx-vp9");
        }
        _ => {
            #[cfg(target_os = "macos")]
            {
                cmd.arg("-c:v").arg("h264_videotoolbox");
                if let Some(bitrate) = settings.video_bitrate_kbps {
                    cmd.arg("-b:v").arg(format!("{}k", bitrate));
                }
            }
            #[cfg(not(target_os = "macos"))]
            {
                cmd.arg("-c:v").arg("libx264").arg("-preset").arg("medium");
                if let Some(bitrate) = settings.video_bitrate_kbps {
                    cmd.arg("-b:v").arg(format!("{}k", bitrate));
                } else {
                    cmd.arg("-crf").arg("18");
                }
            }
        }
    }

    if has_audio_stream {
        cmd.arg("-c:a").arg("aac").arg("-b:a").arg("192k");
    }

    let out_path = Path::new(&settings.output_path);
    let temp_path = build_temp_export_path(out_path, job_id);

    cmd.arg("-t").arg(format!("{:.3}", total_duration));
    cmd.arg(&temp_path);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            let msg = format!("Failed to spawn FFmpeg timeline export: {}", e);
            update_export_job(job_id, ExportJobState::Failed, 0.0, None, Some(msg.clone()));
            return Err(msg);
        }
    };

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
                if !status.success() {
                    let _ = std::fs::remove_file(&temp_path);
                    let msg = format!("FFmpeg export render failed with exit status: {}", status);
                    update_export_job(job_id, ExportJobState::Failed, 0.0, None, Some(msg.clone()));
                    return Err(msg);
                }
                break;
            }
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(50)),
            Err(e) => {
                let _ = std::fs::remove_file(&temp_path);
                let msg = format!("Error waiting for FFmpeg export: {}", e);
                update_export_job(job_id, ExportJobState::Failed, 0.0, None, Some(msg.clone()));
                return Err(msg);
            }
        }
    }

    if let Err(e) = std::fs::rename(&temp_path, out_path) {
        let _ = std::fs::remove_file(&temp_path);
        let msg = format!("Failed to finalize export file: {}", e);
        update_export_job(job_id, ExportJobState::Failed, 0.0, None, Some(msg.clone()));
        return Err(msg);
    }

    update_export_job(
        job_id,
        ExportJobState::Completed,
        1.0,
        Some(settings.output_path.clone()),
        None,
    );
    Ok(settings.output_path.clone())
}
