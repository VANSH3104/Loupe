use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::JoinHandle;

use serde::{Deserialize, Serialize};

use crate::decode::find_ffmpeg_path;
use crate::export::{
    build_temp_export_path, cancel_export_job, expand_output_path, try_register_export_job,
    update_export_job, videotoolbox_h264_args, ExportJobState,
};
use crate::progress::{self, ProgressFn, ProgressTarget, RunError};
use crate::probe::probe_file;

static STREAM_COUNTER: AtomicU64 = AtomicU64::new(1);

fn default_codec() -> String {
    "h264".to_string()
}

fn default_bitrate() -> u32 {
    8000
}

fn default_audio_bitrate() -> u32 {
    192
}

// Defaults to true for bottom-up raw WebGL readback; top-down 2D canvas callers pass false.
fn default_vflip() -> bool {
    true
}

fn default_hardware_accel() -> bool {
    true
}

fn default_volume() -> f64 {
    1.0
}

fn default_speed() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamAudioClip {
    pub file_path: String,
    #[serde(default)]
    pub start: f64,
    pub duration: f64,
    #[serde(default)]
    pub source_in: f64,
    #[serde(default = "default_volume")]
    pub volume: f64,
    #[serde(default = "default_speed")]
    pub speed: f64,
    #[serde(default)]
    pub fade_in: Option<f64>,
    #[serde(default)]
    pub fade_out: Option<f64>,
    /// Play this source span backwards (areverse after atrim).
    #[serde(default)]
    pub reverse: bool,
    /// When this entry is one segment of a longer clip (speed-ramp segmentation), the
    /// segment's offset inside the parent clip, so fades follow the parent clip's timeline.
    #[serde(default)]
    pub envelope_offset: f64,
    /// Parent clip timeline duration for fade envelopes (defaults to `duration`).
    #[serde(default)]
    pub envelope_duration: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamExportConfig {
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    #[serde(default = "default_codec")]
    pub codec: String,
    #[serde(default = "default_bitrate")]
    pub video_bitrate_kbps: u32,
    #[serde(default = "default_audio_bitrate")]
    pub audio_bitrate_kbps: u32,
    #[serde(default)]
    pub ten_bit: bool,
    #[serde(default = "default_vflip")]
    pub vflip: bool,
    #[serde(default = "default_hardware_accel")]
    pub hardware_accel: bool,
    #[serde(default)]
    pub total_frames: u64,
    #[serde(default)]
    pub duration_sec: f64,
    #[serde(default)]
    pub audio_clips: Vec<StreamAudioClip>,
}

/// Frames in flight between the IPC thread and the FFmpeg stdin writer.
const FRAME_QUEUE_DEPTH: usize = 6;

struct StreamExportSession {
    child: Mutex<Child>,
    tx: Mutex<Option<SyncSender<Vec<u8>>>>,
    /// Frame buffers returned by the writer thread after FFmpeg consumed them, so pushing a
    /// borrowed IPC body costs one memcpy and no allocation per frame.
    free_buffers: Arc<Mutex<Vec<Vec<u8>>>>,
    writer_handle: Mutex<Option<JoinHandle<Result<(), String>>>>,
    stderr_handle: Mutex<Option<JoinHandle<String>>>,
    output_path: PathBuf,
    temp_path: PathBuf,
    expected_frame_bytes: usize,
    expected_total_frames: u64,
    frames_written: AtomicU64,
    writer_error: Arc<Mutex<Option<String>>>,
    progress_handle: Mutex<Option<JoinHandle<()>>>,
    progress_target: ProgressTarget,
    on_progress: Option<ProgressFn>,
}

fn session_registry() -> &'static Mutex<HashMap<String, Arc<StreamExportSession>>> {
    static REGISTRY: OnceLock<Mutex<HashMap<String, Arc<StreamExportSession>>>> = OnceLock::new();
    REGISTRY.get_or_init(|| Mutex::new(HashMap::new()))
}

fn lock_sessions() -> std::sync::MutexGuard<'static, HashMap<String, Arc<StreamExportSession>>> {
    session_registry()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn generate_session_id() -> String {
    let seq = STREAM_COUNTER.fetch_add(1, Ordering::SeqCst);
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    format!("stream_{}_{}", ts, seq)
}

fn validate_config(config: &StreamExportConfig) -> Result<(), String> {
    if config.output_path.trim().is_empty() {
        return Err("Output path cannot be empty".to_string());
    }
    if config.width == 0 || config.height == 0 {
        return Err("Export dimensions must be greater than zero".to_string());
    }
    if config.width % 2 != 0 || config.height % 2 != 0 {
        return Err(format!(
            "Export dimensions must be even for yuv420p (got {}x{})",
            config.width, config.height
        ));
    }
    if !config.fps.is_finite() || config.fps <= 0.0 {
        return Err(format!("Invalid export FPS: {}", config.fps));
    }
    Ok(())
}

pub(crate) fn build_atempo_filters(speed: f64) -> Vec<String> {
    let mut filters = Vec::new();
    if !speed.is_finite() || speed <= 0.0 {
        return filters;
    }
    let mut remaining = speed.clamp(0.1, 10.0);
    while remaining > 2.0 + 1e-4 {
        filters.push("atempo=2.0".to_string());
        remaining /= 2.0;
    }
    while remaining < 0.5 - 1e-4 {
        filters.push("atempo=0.5".to_string());
        remaining /= 0.5;
    }
    if (remaining - 1.0).abs() > 0.0001 {
        filters.push(format!("atempo={:.4}", remaining));
    }
    filters
}

fn build_video_filter(vflip: bool, target_pix_fmt: &str) -> String {
    if vflip {
        format!("vflip,scale=out_color_matrix=bt709,format={}", target_pix_fmt)
    } else {
        format!("scale=out_color_matrix=bt709,format={}", target_pix_fmt)
    }
}

struct ResolvedAudioClip {
    path: PathBuf,
    start: f64,
    duration: f64,
    source_in: f64,
    volume: f64,
    speed: f64,
    fade_in: Option<f64>,
    fade_out: Option<f64>,
    reverse: bool,
    envelope_offset: f64,
    envelope_duration: f64,
}

fn resolve_audio_clips(clips: &[StreamAudioClip]) -> Vec<ResolvedAudioClip> {
    let mut resolved = Vec::new();
    let mut has_audio_cache: HashMap<PathBuf, bool> = HashMap::new();
    for clip in clips {
        if clip.file_path.trim().is_empty() {
            continue;
        }
        if !clip.duration.is_finite() || clip.duration <= 0.01 {
            continue;
        }
        if !clip.volume.is_finite() || clip.volume <= 0.0001 {
            continue;
        }
        let path = expand_output_path(&clip.file_path);
        if !path.is_file() {
            continue;
        }
        // Only include files that actually contain an audio stream so FFmpeg never errors.
        let has_audio = *has_audio_cache.entry(path.clone()).or_insert_with(|| {
            probe_file(&path).map(|meta| meta.has_audio).unwrap_or(false)
        });
        if !has_audio {
            continue;
        }
        let speed = if clip.speed.is_finite() && clip.speed > 0.0 {
            clip.speed.clamp(0.1, 10.0)
        } else {
            1.0
        };
        resolved.push(ResolvedAudioClip {
            path,
            start: clip.start.max(0.0),
            duration: clip.duration,
            source_in: clip.source_in.max(0.0),
            volume: clip.volume.min(4.0),
            speed,
            fade_in: clip.fade_in,
            fade_out: clip.fade_out,
            reverse: clip.reverse,
            envelope_offset: if clip.envelope_offset.is_finite() { clip.envelope_offset.max(0.0) } else { 0.0 },
            envelope_duration: clip
                .envelope_duration
                .filter(|d| d.is_finite() && *d > 0.0)
                .unwrap_or(clip.duration),
        });
    }
    resolved
}

/// Unique input files for the audio clips (each opened once) and, per clip, its input slot.
fn plan_audio_inputs(clips: &[ResolvedAudioClip]) -> (Vec<PathBuf>, Vec<usize>) {
    let mut paths: Vec<PathBuf> = Vec::new();
    let mut slot_of_clip = Vec::with_capacity(clips.len());
    for clip in clips {
        let slot = match paths.iter().position(|p| *p == clip.path) {
            Some(i) => i,
            None => {
                paths.push(clip.path.clone());
                paths.len() - 1
            }
        };
        slot_of_clip.push(slot);
    }
    (paths, slot_of_clip)
}

/// Builds the audio part of a filter_complex: shared inputs are split with `asplit`, each clip
/// gets its own chain, and the mix is pinned to `total_duration_sec`.
fn build_audio_graph(
    clips: &[ResolvedAudioClip],
    first_input_index: usize,
    total_duration_sec: f64,
) -> Vec<String> {
    let (paths, slot_of_clip) = plan_audio_inputs(clips);
    let mut parts = Vec::new();
    let mut source_label: Vec<Vec<String>> = vec![Vec::new(); paths.len()];
    for (slot, _) in paths.iter().enumerate() {
        let users = slot_of_clip.iter().filter(|s| **s == slot).count();
        if users > 1 {
            let labels: Vec<String> = (0..users).map(|k| format!("as{}_{}", slot, k)).collect();
            parts.push(format!(
                "[{}:a]asplit={}{}",
                first_input_index + slot,
                users,
                labels.iter().map(|l| format!("[{}]", l)).collect::<String>()
            ));
            source_label[slot] = labels;
        } else {
            source_label[slot] = vec![format!("{}:a", first_input_index + slot)];
        }
    }
    let mut next_use = vec![0usize; paths.len()];
    let mut mixed_labels = Vec::with_capacity(clips.len());
    for (idx, clip) in clips.iter().enumerate() {
        let slot = slot_of_clip[idx];
        let src = source_label[slot][next_use[slot]].clone();
        next_use[slot] += 1;
        let label = format!("a{}", idx);
        parts.push(format!("[{}]{}[{}]", src, build_audio_clip_chain(clip).join(","), label));
        mixed_labels.push(format!("[{}]", label));
    }
    parts.push(build_audio_mix(&mixed_labels, total_duration_sec));
    parts
}

/// Per-clip audio chain: source window, reverse, tempo, format, gain, fades, timeline delay.
/// `clip.duration` is the timeline duration; the source window is `duration * speed` long.
fn build_audio_clip_chain(clip: &ResolvedAudioClip) -> Vec<String> {
    let src_duration = (clip.duration * clip.speed).max(0.001);
    let delay_ms = (clip.start * 1000.0).round() as u64;
    let mut chain = vec![
        format!("atrim=start={:.6}:duration={:.6}", clip.source_in, src_duration),
        "asetpts=PTS-STARTPTS".to_string(),
    ];
    if clip.reverse {
        chain.push("areverse".to_string());
    }
    chain.extend(build_atempo_filters(clip.speed));
    chain.push("aresample=48000".to_string());
    chain.push("aformat=sample_fmts=fltp:channel_layouts=stereo".to_string());
    chain.push(format!("volume={:.3}", clip.volume));
    let fade_in = clip.fade_in.filter(|f| f.is_finite() && *f > 0.02);
    let fade_out = clip.fade_out.filter(|f| f.is_finite() && *f > 0.02);
    let is_segment = clip.envelope_offset > 1e-6 || (clip.envelope_duration - clip.duration).abs() > 1e-6;
    if is_segment {
        // Fades are defined on the parent clip; evaluate them at the segment's parent time.
        let mut factors: Vec<String> = Vec::new();
        if let Some(fi) = fade_in {
            factors.push(format!("clip((t+{:.6})/{:.6},0,1)", clip.envelope_offset, fi));
        }
        if let Some(fo) = fade_out {
            factors.push(format!(
                "clip(({:.6}-(t+{:.6}))/{:.6},0,1)",
                clip.envelope_duration, clip.envelope_offset, fo
            ));
        }
        if !factors.is_empty() {
            chain.push(format!("volume='{}':eval=frame", factors.join("*")));
        }
    } else {
        if let Some(fi) = fade_in {
            chain.push(format!("afade=t=in:st=0:d={:.3}", fi.min(clip.duration)));
        }
        if let Some(fo) = fade_out {
            let st = (clip.duration - fo).max(0.0);
            chain.push(format!("afade=t=out:st={:.3}:d={:.3}", st, fo.min(clip.duration)));
        }
    }
    if delay_ms > 0 {
        chain.push(format!("adelay={}|{}", delay_ms, delay_ms));
        // FFmpeg 9 `adelay` can emit frames without timestamps, and the final `atrim`
        // then drops the delay. Re-stamp from the sample count.
        chain.push("asetpts=N/SR/TB".to_string());
    }
    chain
}

/// Mixes the per-clip labels and pins the mix to exactly `total_duration_sec` (pad with
/// silence, then trim) so the audio stream is never shorter or longer than the video.
fn build_audio_mix(labels: &[String], total_duration_sec: f64) -> String {
    let mut mix_chain = format!(
        "{}amix=inputs={}:dropout_transition=0:normalize=0,asetpts=N/SR/TB",
        labels.join(""),
        labels.len()
    );
    if labels.len() > 1 {
        mix_chain.push_str(",alimiter=limit=0.98");
    }
    if total_duration_sec.is_finite() && total_duration_sec > 0.0 {
        mix_chain.push_str(&format!(
            ",apad=whole_dur={:.6},atrim=0:{:.6},asetpts=PTS-STARTPTS",
            total_duration_sec, total_duration_sec
        ));
    }
    mix_chain.push_str("[aout]");
    mix_chain
}

fn ffmpeg_supports_videotoolbox(ffmpeg: &std::path::Path, width: u32, height: u32, fps: f64) -> bool {
    #[cfg(target_os = "macos")]
    {
        if width < 320 || height < 240 || width > 4096 || height > 4096 {
            return false;
        }
        let fps_key = fps.round().clamp(1.0, 240.0) as u32;
        static VT_CACHE: OnceLock<Mutex<HashMap<(u32, u32, u32), bool>>> = OnceLock::new();
        let cache = VT_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
        if let Some(&cached) = cache
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .get(&(width, height, fps_key))
        {
            return cached;
        }
        let size_arg = format!("color=c=black:s={}x{}:d=0.04:r={}", width, height, fps_key);
        let ok = Command::new(ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                &size_arg,
                "-frames:v",
                "1",
                "-c:v",
                "h264_videotoolbox",
                "-profile:v",
                "high",
                "-level:v",
                "5.2",
                "-f",
                "null",
                "-",
            ])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        cache
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .insert((width, height, fps_key), ok);
        ok
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (ffmpeg, width, height, fps);
        false
    }
}

fn build_stream_filter_complex(
    vflip: bool,
    target_pix_fmt: &str,
    audio_clips: &[ResolvedAudioClip],
    total_duration_sec: f64,
) -> String {
    let mut parts = Vec::new();
    parts.push(format!("[0:v]{}[vout]", build_video_filter(vflip, target_pix_fmt)));

    if !audio_clips.is_empty() {
        parts.extend(build_audio_graph(audio_clips, 1, total_duration_sec));
    }

    parts.join(";")
}

pub fn start_stream_export(config: &StreamExportConfig) -> Result<String, String> {
    start_stream_export_with_progress(config, None)
}

/// `start_stream_export` that reports FFmpeg's encoding and muxing progress. Event
/// `job_id` is the returned session id.
pub fn start_stream_export_with_progress(
    config: &StreamExportConfig,
    on_progress: Option<ProgressFn>,
) -> Result<String, String> {
    let on_progress = on_progress.map(progress::monotonic);
    validate_config(config)?;

    let ffmpeg = find_ffmpeg_path()
        .ok_or_else(|| "FFmpeg not found. Install FFmpeg to enable video export.".to_string())?;

    let output_path = expand_output_path(&config.output_path);
    if let Some(parent) = output_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| {
                format!(
                    "Failed to create export directory '{}': {}",
                    parent.display(),
                    e
                )
            })?;
        }
    }

    let codec_norm = config.codec.trim().to_ascii_lowercase();
    let target_pix_fmt = match codec_norm.as_str() {
        "prores" => "yuv422p10le",
        "vp9" if config.ten_bit => "yuv420p10le",
        _ if config.ten_bit => "yuv420p10le",
        _ => "yuv420p",
    };

    let resolved_audio = resolve_audio_clips(&config.audio_clips);
    let session_id = generate_session_id();
    let temp_path = build_temp_export_path(&output_path, &session_id);
    let size_arg = format!("{}x{}", config.width, config.height);
    let fps_arg = format!("{:.6}", config.fps);
    // Audio is pinned to the exact video length (frames / fps) so A/V never drift apart.
    let expected_duration = if config.total_frames > 0 {
        config.total_frames as f64 / config.fps
    } else if config.duration_sec.is_finite() && config.duration_sec > 0.0 {
        config.duration_sec
    } else {
        0.0
    };
    let filter_complex = build_stream_filter_complex(
        config.vflip,
        target_pix_fmt,
        &resolved_audio,
        expected_duration,
    );

    let mut cmd = Command::new(&ffmpeg);
    cmd.args(progress::PROGRESS_ARGS)
        .arg("-y")
        .arg("-f")
        .arg("rawvideo")
        .arg("-pix_fmt")
        .arg("rgba")
        .arg("-s")
        .arg(&size_arg)
        .arg("-r")
        .arg(&fps_arg)
        .arg("-i")
        .arg("-");

    for path in plan_audio_inputs(&resolved_audio).0 {
        cmd.arg("-i").arg(path);
    }

    cmd.arg("-filter_complex")
        .arg(&filter_complex)
        .arg("-map")
        .arg("[vout]")
        // Exact constant frame rate: one output frame per pushed frame, monotonic PTS.
        .arg("-fps_mode")
        .arg("cfr")
        .arg("-r")
        .arg(&fps_arg);
    if config.total_frames > 0 {
        cmd.arg("-frames:v").arg(config.total_frames.to_string());
    }

    // Audio muxing uses 48 kHz stereo AAC (or Opus for VP9) at the configured bitrate (default 192 kbps).
    if !resolved_audio.is_empty() {
        let audio_kbps = if config.audio_bitrate_kbps > 0 {
            config.audio_bitrate_kbps.clamp(64, 512)
        } else {
            192
        };
        let audio_bitrate_arg = format!("{}k", audio_kbps);
        let audio_codec = if codec_norm == "vp9" {
            "libopus"
        } else {
            "aac"
        };
        cmd.arg("-map")
            .arg("[aout]")
            .arg("-c:a")
            .arg(audio_codec)
            .arg("-b:a")
            .arg(&audio_bitrate_arg)
            .arg("-ar")
            .arg("48000")
            .arg("-ac")
            .arg("2");
    }

    match codec_norm.as_str() {
        "prores" => {
            cmd.arg("-c:v")
                .arg("prores_ks")
                .arg("-profile:v")
                .arg("3")
                .arg("-vendor")
                .arg("apl0")
                .arg("-threads")
                .arg("0")
                .arg("-pix_fmt")
                .arg("yuv422p10le");
        }
        "vp9" => {
            cmd.arg("-c:v")
                .arg("libvpx-vp9")
                .arg("-deadline")
                .arg("good")
                .arg("-cpu-used")
                .arg("4")
                .arg("-row-mt")
                .arg("1")
                .arg("-tile-columns")
                .arg("2")
                .arg("-threads")
                .arg("8")
                .arg("-pix_fmt")
                .arg(target_pix_fmt);
            if config.ten_bit {
                cmd.arg("-profile:v").arg("2");
            }
            if config.video_bitrate_kbps > 0 {
                cmd.arg("-b:v")
                    .arg(format!("{}k", config.video_bitrate_kbps));
            } else {
                cmd.arg("-crf").arg("24").arg("-b:v").arg("0");
            }
        }
        _ => {
            if config.hardware_accel
                && !config.ten_bit
                && ffmpeg_supports_videotoolbox(&ffmpeg, config.width, config.height, config.fps)
            {
                cmd.args(videotoolbox_h264_args(config.video_bitrate_kbps));
            } else {
                cmd.arg("-c:v")
                    .arg("libx264")
                    .arg("-preset")
                    .arg("veryfast")
                    .arg("-pix_fmt")
                    .arg(target_pix_fmt);
                if config.video_bitrate_kbps > 0 {
                    cmd.arg("-b:v")
                        .arg(format!("{}k", config.video_bitrate_kbps));
                } else {
                    cmd.arg("-crf").arg("18");
                }
            }
            // faststart rewrites the entire MP4 at finalization, doubling peak disk usage on multi-hour exports.
            if expected_duration <= 600.0 {
                cmd.arg("-movflags").arg("+faststart");
            }
        }
    }

    cmd.arg("-avoid_negative_ts")
        .arg("make_zero")
        .arg("-colorspace")
        .arg("bt709")
        .arg("-color_primaries")
        .arg("bt709")
        .arg("-color_trc")
        .arg("bt709");

    cmd.arg(&temp_path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn FFmpeg ({}): {}", ffmpeg.display(), e))?;

    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Failed to open FFmpeg stdin pipe".to_string())?;
    let stderr_handle = child.stderr.take().map(progress::spawn_stderr_reader);
    let progress_target = ProgressTarget {
        job_id: session_id.clone(),
        total_frames: config.total_frames,
        total_duration_sec: expected_duration,
    };
    let progress_handle = child.stdout.take().map(|out| {
        progress::spawn_progress_reader(out, progress_target.clone(), on_progress.clone())
    });

    let expected_frame_bytes = (config.width as usize)
        .checked_mul(config.height as usize)
        .and_then(|px| px.checked_mul(4))
        .ok_or_else(|| "Frame byte size overflow".to_string())?;

    let (tx, rx) = sync_channel::<Vec<u8>>(FRAME_QUEUE_DEPTH);
    let writer_error: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
    let writer_error_clone = Arc::clone(&writer_error);
    let free_buffers: Arc<Mutex<Vec<Vec<u8>>>> = Arc::new(Mutex::new(Vec::new()));
    let free_buffers_writer = Arc::clone(&free_buffers);
    let writer_handle = std::thread::spawn(move || -> Result<(), String> {
        while let Ok(frame) = rx.recv() {
            // Write each contiguous RGBA frame directly to the pipe; BufWriter would copy
            // 8-33 MB frames through a smaller intermediate buffer for no syscall savings.
            if let Err(e) = stdin.write_all(&frame) {
                let msg = e.to_string();
                *writer_error_clone.lock().unwrap_or_else(|p| p.into_inner()) = Some(msg.clone());
                return Err(msg);
            }
            let mut pool = free_buffers_writer.lock().unwrap_or_else(|p| p.into_inner());
            if pool.len() < FRAME_QUEUE_DEPTH + 2 {
                pool.push(frame);
            }
        }
        let _ = stdin.flush();
        drop(stdin);
        Ok(())
    });

    let session = Arc::new(StreamExportSession {
        child: Mutex::new(child),
        tx: Mutex::new(Some(tx)),
        free_buffers,
        writer_handle: Mutex::new(Some(writer_handle)),
        stderr_handle: Mutex::new(stderr_handle),
        output_path,
        temp_path,
        expected_frame_bytes,
        expected_total_frames: config.total_frames,
        frames_written: AtomicU64::new(0),
        writer_error,
        progress_handle: Mutex::new(progress_handle),
        progress_target,
        on_progress,
    });

    lock_sessions().insert(session_id.clone(), session);
    Ok(session_id)
}

fn find_session(session_id: &str) -> Result<Arc<StreamExportSession>, String> {
    lock_sessions()
        .get(session_id)
        .cloned()
        .ok_or_else(|| format!("Unknown export session '{}'", session_id))
}

/// Copies a borrowed RGBA frame (for example a Tauri IPC body) into a pooled buffer that the
/// writer thread recycles, so steady-state export allocates no per-frame memory.
pub fn take_stream_frame_buffer(session_id: &str, rgba_bytes: &[u8]) -> Result<Vec<u8>, String> {
    let session = find_session(session_id)?;
    if rgba_bytes.len() != session.expected_frame_bytes {
        return Err(format!(
            "Invalid RGBA frame size: expected {} bytes, got {}",
            session.expected_frame_bytes,
            rgba_bytes.len()
        ));
    }
    let recycled = session
        .free_buffers
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .pop();
    let buf = match recycled {
        Some(mut b) if b.len() == rgba_bytes.len() => {
            b.copy_from_slice(rgba_bytes);
            b
        }
        _ => {
            let mut b = Vec::with_capacity(rgba_bytes.len());
            b.extend_from_slice(rgba_bytes);
            b
        }
    };
    Ok(buf)
}

pub fn push_stream_frame(session_id: &str, rgba_bytes: &[u8]) -> Result<(), String> {
    let buf = take_stream_frame_buffer(session_id, rgba_bytes)?;
    push_stream_frame_owned(session_id, buf)
}

pub fn push_stream_frame_owned(session_id: &str, rgba_bytes: Vec<u8>) -> Result<(), String> {
    let session = find_session(session_id)?;

    if rgba_bytes.len() != session.expected_frame_bytes {
        return Err(format!(
            "Invalid RGBA frame size: expected {} bytes, got {}",
            session.expected_frame_bytes,
            rgba_bytes.len()
        ));
    }

    if let Some(err) = session
        .writer_error
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .clone()
    {
        let _ = cancel_stream_export(session_id);
        return Err(format!("Failed writing frame to FFmpeg: {}", err));
    }

    let tx = session
        .tx
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .clone()
        .ok_or_else(|| format!("Export session '{}' stdin already closed", session_id))?;

    if tx.send(rgba_bytes).is_err() {
        let writer_err = session
            .writer_error
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .clone()
            .unwrap_or_else(|| "FFmpeg writer channel closed".to_string());
        let stderr = session
            .stderr_handle
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .take()
            .and_then(|h| h.join().ok())
            .unwrap_or_default();
        let _ = cancel_stream_export(session_id);
        let detail = if stderr.trim().is_empty() {
            writer_err
        } else {
            format!("{}\nFFmpeg stderr:\n{}", writer_err, stderr.trim())
        };
        return Err(format!("Failed writing frame to FFmpeg: {}", detail));
    }

    session.frames_written.fetch_add(1, Ordering::SeqCst);
    Ok(())
}

pub fn finish_stream_export(session_id: &str) -> Result<String, String> {
    // The session stays registered until FFmpeg exits, so muxing can still be cancelled.
    let session = find_session(session_id)?;

    drop(session.tx.lock().unwrap_or_else(|p| p.into_inner()).take());
    if let Some(cb) = session.on_progress.as_ref() {
        cb(progress::event(&session.progress_target, "finalizing", 99.0));
    }

    let writer_result = session
        .writer_handle
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .take()
        .map(|wh| wh.join());
    if let Some(Ok(Err(err))) = writer_result {
        let stderr = session
            .stderr_handle
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .take();
        let _ = cancel_stream_export(session_id);
        let stderr = stderr.and_then(|h| h.join().ok()).unwrap_or_default();
        return Err(if stderr.trim().is_empty() {
            format!("Failed writing frames to FFmpeg: {}", err)
        } else {
            format!("Failed writing frames to FFmpeg: {}\n{}", err, stderr.trim())
        });
    }

    let status = loop {
        if !lock_sessions().contains_key(session_id) {
            return Err("Export cancelled by user".to_string());
        }
        let polled = session
            .child
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .try_wait()
            .map_err(|e| format!("Failed waiting for FFmpeg: {}", e))?;
        match polled {
            Some(status) => break status,
            None => std::thread::sleep(std::time::Duration::from_millis(20)),
        }
    };
    if lock_sessions().remove(session_id).is_none() {
        return Err("Export cancelled by user".to_string());
    }
    if let Some(h) = session.progress_handle.lock().unwrap_or_else(|p| p.into_inner()).take() {
        let _ = h.join();
    }

    let stderr = session
        .stderr_handle
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .take()
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    if !status.success() {
        let _ = fs::remove_file(&session.temp_path);
        let detail = stderr.trim();
        return Err(if detail.is_empty() {
            format!("FFmpeg exited with status {}", status)
        } else {
            format!("FFmpeg exited with status {}:\n{}", status, detail)
        });
    }

    let written = session.frames_written.load(Ordering::SeqCst);
    if written == 0 {
        let _ = fs::remove_file(&session.temp_path);
        return Err("No frames were written to the export session".to_string());
    }
    if session.expected_total_frames > 0 && written != session.expected_total_frames {
        let _ = fs::remove_file(&session.temp_path);
        return Err(format!(
            "Incomplete export: wrote {} of {} expected frames",
            written, session.expected_total_frames
        ));
    }

    fs::rename(&session.temp_path, &session.output_path).map_err(|e| {
        let _ = fs::remove_file(&session.temp_path);
        format!(
            "Failed moving temp export '{}' to '{}': {}",
            session.temp_path.display(),
            session.output_path.display(),
            e
        )
    })?;

    if let Some(cb) = session.on_progress.as_ref() {
        cb(progress::event(&session.progress_target, "done", 100.0));
    }
    Ok(session.output_path.to_string_lossy().to_string())
}

pub fn cancel_stream_export(session_id: &str) -> Result<(), String> {
    if let Some(session) = lock_sessions().remove(session_id) {
        drop(session.tx.lock().unwrap_or_else(|p| p.into_inner()).take());
        {
            let mut child = session.child.lock().unwrap_or_else(|p| p.into_inner());
            let _ = child.kill();
            let _ = child.wait();
        }
        if let Some(wh) = session.writer_handle.lock().unwrap_or_else(|p| p.into_inner()).take() {
            let _ = wh.join();
        }
        if let Some(handle) = session.stderr_handle.lock().unwrap_or_else(|p| p.into_inner()).take() {
            let _ = handle.join();
        }
        if let Some(handle) = session.progress_handle.lock().unwrap_or_else(|p| p.into_inner()).take() {
            let _ = handle.join();
        }
        let _ = fs::remove_file(&session.temp_path);
    }
    Ok(())
}

pub fn export_audio_only(
    output_path: &str,
    format: &str,
    duration_sec: f64,
    audio_bitrate_kbps: u32,
    audio_clips: &[StreamAudioClip],
) -> Result<String, String> {
    export_audio_only_job(
        &generate_session_id(),
        output_path,
        format,
        duration_sec,
        audio_bitrate_kbps,
        audio_clips,
        None,
    )
}

/// Audio-only export registered as a cancellable job (see `request_export_cancel`).
pub fn export_audio_only_job(
    job_id: &str,
    output_path: &str,
    format: &str,
    duration_sec: f64,
    audio_bitrate_kbps: u32,
    audio_clips: &[StreamAudioClip],
    on_progress: Option<ProgressFn>,
) -> Result<String, String> {
    if output_path.trim().is_empty() {
        return Err("Output path cannot be empty".to_string());
    }
    let ffmpeg = find_ffmpeg_path()
        .ok_or_else(|| "FFmpeg not found. Install FFmpeg to enable audio export.".to_string())?;

    let resolved_audio = resolve_audio_clips(audio_clips);
    if resolved_audio.is_empty() {
        return Err("No playable audio tracks found on the timeline.".to_string());
    }

    let final_path = expand_output_path(output_path);
    if let Some(parent) = final_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| {
                format!(
                    "Failed to create export directory '{}': {}",
                    parent.display(),
                    e
                )
            })?;
        }
    }

    let temp_path = build_temp_export_path(&final_path, job_id);

    let filter_parts = build_audio_graph(&resolved_audio, 0, duration_sec);

    let mut cmd = Command::new(&ffmpeg);
    cmd.args(progress::PROGRESS_ARGS).arg("-y");
    for path in plan_audio_inputs(&resolved_audio).0 {
        cmd.arg("-i").arg(path);
    }
    cmd.arg("-filter_complex")
        .arg(filter_parts.join(";"))
        .arg("-map")
        .arg("[aout]");

    match format.trim().to_ascii_lowercase().as_str() {
        "wav" => {
            cmd.arg("-c:a")
                .arg("pcm_s16le")
                .arg("-ar")
                .arg("48000")
                .arg("-ac")
                .arg("2");
        }
        "mp3" => {
            let kbps = if audio_bitrate_kbps > 0 {
                audio_bitrate_kbps
            } else {
                192
            };
            cmd.arg("-c:a")
                .arg("libmp3lame")
                .arg("-b:a")
                .arg(format!("{}k", kbps))
                .arg("-ar")
                .arg("48000")
                .arg("-ac")
                .arg("2");
        }
        other => {
            return Err(format!("Unsupported audio-only export format: '{}'", other));
        }
    }

    cmd.arg(&temp_path);

    let cancel = try_register_export_job(job_id)?;
    let target = ProgressTarget {
        job_id: job_id.to_string(),
        total_frames: 0,
        total_duration_sec: duration_sec,
    };
    if let Err(err) = progress::run_with_progress(cmd, target.clone(), &cancel, on_progress.clone()) {
        let _ = fs::remove_file(&temp_path);
        let (state, msg) = match err {
            RunError::Cancelled => {
                cancel_export_job(job_id);
                (ExportJobState::Cancelled, "Export cancelled by user".to_string())
            }
            RunError::Failed(e) => (ExportJobState::Failed, format!("FFmpeg audio export failed: {}", e)),
        };
        update_export_job(job_id, state, 0.0, None, Some(msg.clone()));
        return Err(msg);
    }

    fs::rename(&temp_path, &final_path).map_err(|e| {
        let _ = fs::remove_file(&temp_path);
        format!(
            "Failed moving temp audio export '{}' to '{}': {}",
            temp_path.display(),
            final_path.display(),
            e
        )
    })?;

    update_export_job(job_id, ExportJobState::Completed, 1.0, None, None);
    if let Some(cb) = on_progress.as_ref() {
        cb(progress::event(&target, "done", 100.0));
    }
    Ok(final_path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::export::validate_exported_output;

    #[test]
    fn test_stream_export_raw_rgba_to_mp4() {
        if find_ffmpeg_path().is_none() {
            eprintln!("SKIP test_stream_export_raw_rgba_to_mp4: ffmpeg not found");
            return;
        }

        let dir = std::env::temp_dir().join(format!("loupe_stream_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let out_path = dir.join("stream_out.mp4");

        let width: u32 = 320;
        let height: u32 = 180;
        let fps: f64 = 30.0;
        let total_frames: u64 = 15;

        let session_id = start_stream_export(&StreamExportConfig {
            output_path: out_path.to_string_lossy().to_string(),
            width,
            height,
            fps,
            codec: "h264".to_string(),
            video_bitrate_kbps: 2000,
            audio_bitrate_kbps: 192,
            ten_bit: false,
            vflip: true,
            hardware_accel: true,
            total_frames,
            duration_sec: 0.5,
            audio_clips: vec![],
        })
        .expect("start_stream_export should succeed");

        let mut frame = vec![0u8; (width * height * 4) as usize];
        for i in 0..total_frames {
            let r = ((i * 17) % 255) as u8;
            let g = ((255 - i * 15) % 255) as u8;
            let b = ((i * 31) % 255) as u8;
            for px in frame.chunks_exact_mut(4) {
                px[0] = r;
                px[1] = g;
                px[2] = b;
                px[3] = 255;
            }
            push_stream_frame(&session_id, &frame).expect("push_stream_frame should succeed");
        }

        let final_path = finish_stream_export(&session_id).expect("finish should succeed");
        assert!(PathBuf::from(&final_path).exists());

        let validation = validate_exported_output(&final_path, 0.5, true, false);
        assert!(
            validation.valid,
            "Expected valid streamed MP4, got errors: {:?}",
            validation.errors
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_stream_export_muxes_audio_in_sync() {
        let Some(ffmpeg) = find_ffmpeg_path() else {
            return;
        };
        let dir = std::env::temp_dir().join(format!("loupe_stream_audio_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let wav_path = dir.join("tone.wav");
        let out_path = dir.join("stream_with_audio.mp4");

        let status = Command::new(&ffmpeg)
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=0.8",
                wav_path.to_str().unwrap(),
            ])
            .status()
            .expect("generate wav");
        assert!(status.success());

        let width: u32 = 160;
        let height: u32 = 90;
        let fps: f64 = 30.0;
        let total_frames: u64 = 15;

        let session_id = start_stream_export(&StreamExportConfig {
            output_path: out_path.to_string_lossy().to_string(),
            width,
            height,
            fps,
            codec: "h264".to_string(),
            video_bitrate_kbps: 1000,
            audio_bitrate_kbps: 192,
            ten_bit: false,
            vflip: false,
            hardware_accel: true,
            total_frames,
            duration_sec: 0.5,
            audio_clips: vec![StreamAudioClip {
                file_path: wav_path.to_string_lossy().to_string(),
                start: 0.1,
                duration: 0.4,
                source_in: 0.0,
                volume: 0.8,
                speed: 1.0,
                fade_in: Some(0.05),
                fade_out: Some(0.05),
                reverse: false,
                envelope_offset: 0.0,
                envelope_duration: None,
            }],
        })
        .expect("start_stream_export with audio should succeed");

        let frame = vec![128u8; (width * height * 4) as usize];
        for _ in 0..total_frames {
            push_stream_frame(&session_id, &frame).expect("push_stream_frame should succeed");
        }

        let final_path = finish_stream_export(&session_id).expect("finish should succeed");
        let validation = validate_exported_output(&final_path, 0.5, true, true);
        assert!(
            validation.valid,
            "Expected valid MP4 with audio, got errors: {:?}",
            validation.errors
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_export_audio_only_mp3_and_wav() {
        let Some(ffmpeg) = find_ffmpeg_path() else {
            return;
        };
        let dir = std::env::temp_dir().join(format!("loupe_audio_only_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let src_wav = dir.join("src.wav");
        let out_mp3 = dir.join("out.mp3");
        let out_wav = dir.join("out.wav");

        let status = Command::new(&ffmpeg)
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=523.25:duration=0.6",
                src_wav.to_str().unwrap(),
            ])
            .status()
            .expect("generate src wav");
        assert!(status.success());

        let clips = vec![StreamAudioClip {
            file_path: src_wav.to_string_lossy().to_string(),
            start: 0.0,
            duration: 0.5,
            source_in: 0.0,
            volume: 1.0,
            speed: 1.0,
            fade_in: Some(0.05),
            fade_out: Some(0.05),
            reverse: false,
            envelope_offset: 0.0,
            envelope_duration: None,
        }];

        let mp3_path = export_audio_only(&out_mp3.to_string_lossy(), "mp3", 0.5, 192, &clips)
            .expect("mp3 export should succeed");
        let mp3_val = validate_exported_output(&mp3_path, 0.5, false, true);
        assert!(mp3_val.valid, "MP3 validation failed: {:?}", mp3_val.errors);

        let wav_path = export_audio_only(&out_wav.to_string_lossy(), "wav", 0.5, 0, &clips)
            .expect("wav export should succeed");
        let wav_val = validate_exported_output(&wav_path, 0.5, false, true);
        assert!(wav_val.valid, "WAV validation failed: {:?}", wav_val.errors);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_stream_export_shorter_audio_no_broken_pipe() {
        let Some(ffmpeg) = find_ffmpeg_path() else {
            return;
        };
        let dir = std::env::temp_dir().join(format!("loupe_stream_short_audio_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let wav_path = dir.join("short.wav");
        let out_path = dir.join("longer_video_short_audio.mp4");

        let status = Command::new(&ffmpeg)
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=0.25",
                wav_path.to_str().unwrap(),
            ])
            .status()
            .expect("generate short wav");
        assert!(status.success());

        let width: u32 = 160;
        let height: u32 = 90;
        let fps: f64 = 30.0;
        let total_frames: u64 = 30; // 1.0s video vs 0.25s audio

        let session_id = start_stream_export(&StreamExportConfig {
            output_path: out_path.to_string_lossy().to_string(),
            width,
            height,
            fps,
            codec: "h264".to_string(),
            video_bitrate_kbps: 1000,
            audio_bitrate_kbps: 192,
            ten_bit: false,
            vflip: false,
            hardware_accel: true,
            total_frames,
            duration_sec: 1.0,
            audio_clips: vec![StreamAudioClip {
                file_path: wav_path.to_string_lossy().to_string(),
                start: 0.0,
                duration: 0.25,
                source_in: 0.0,
                volume: 1.0,
                speed: 1.0,
                fade_in: None,
                fade_out: None,
                reverse: false,
                envelope_offset: 0.0,
                envelope_duration: None,
            }],
        })
        .expect("start_stream_export should succeed");

        let frame = vec![64u8; (width * height * 4) as usize];
        for _ in 0..total_frames {
            push_stream_frame(&session_id, &frame)
                .expect("push_stream_frame must not hit broken pipe when audio is shorter");
        }

        let final_path = finish_stream_export(&session_id).expect("finish should succeed");
        let validation = validate_exported_output(&final_path, 1.0, true, true);
        assert!(
            validation.valid,
            "Expected valid 1.0s MP4 with padded audio, got errors: {:?}",
            validation.errors
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_stream_export_cancel_cleans_temp_file() {
        if find_ffmpeg_path().is_none() {
            return;
        }
        let dir = std::env::temp_dir().join(format!("loupe_stream_cancel_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let out_path = dir.join("cancelled.mp4");

        let session_id = start_stream_export(&StreamExportConfig {
            output_path: out_path.to_string_lossy().to_string(),
            width: 160,
            height: 90,
            fps: 30.0,
            codec: "h264".to_string(),
            video_bitrate_kbps: 1000,
            audio_bitrate_kbps: 192,
            ten_bit: false,
            vflip: true,
            hardware_accel: true,
            total_frames: 10,
            duration_sec: 0.33,
            audio_clips: vec![],
        })
        .expect("start_stream_export should succeed");

        cancel_stream_export(&session_id).expect("cancel should succeed");
        assert!(!out_path.exists());
        let remaining: Vec<_> = fs::read_dir(&dir).unwrap().collect();
        assert!(
            remaining.is_empty(),
            "Expected temp file cleaned up after cancel, found {:?}",
            remaining
        );

        let _ = fs::remove_dir_all(&dir);
    }

    fn ffprobe_value(path: &std::path::Path, stream: &str, entries: &str) -> String {
        let ffprobe = crate::probe::find_ffprobe_path().expect("ffprobe");
        let out = Command::new(ffprobe)
            .args(["-v", "error", "-count_frames", "-select_streams", stream, "-show_entries", entries, "-of", "default=nw=1:nk=1"])
            .arg(path)
            .output()
            .expect("run ffprobe");
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    /// Exported frame count must equal round(duration * fps) exactly, at a constant frame rate,
    /// with the audio stream padded/trimmed to the same length (no video longer than audio).
    #[test]
    fn test_stream_export_exact_cfr_frame_count_and_av_length() {
        let Some(ffmpeg) = find_ffmpeg_path() else {
            eprintln!("SKIP test_stream_export_exact_cfr_frame_count_and_av_length: ffmpeg not found");
            return;
        };
        if crate::probe::find_ffprobe_path().is_none() {
            return;
        }
        let dir = std::env::temp_dir().join(format!("loupe_stream_cfr_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let wav = dir.join("tone.wav");
        assert!(Command::new(&ffmpeg)
            .args(["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.4"])
            .arg(&wav)
            .status()
            .unwrap()
            .success());

        for fps in [24.0_f64, 30.0, 60.0] {
            let duration = 1.37_f64;
            let total_frames = (duration * fps).round() as u64;
            let out_path = dir.join(format!("cfr_{}.mp4", fps as u32));
            let (w, h) = (64u32, 36u32);
            let session = start_stream_export(&StreamExportConfig {
                output_path: out_path.to_string_lossy().to_string(),
                width: w,
                height: h,
                fps,
                codec: "h264".to_string(),
                video_bitrate_kbps: 0,
                audio_bitrate_kbps: 128,
                ten_bit: false,
                vflip: false,
                hardware_accel: false,
                total_frames,
                duration_sec: duration,
                audio_clips: vec![StreamAudioClip {
                    file_path: wav.to_string_lossy().to_string(),
                    start: 0.2,
                    duration: 0.4,
                    source_in: 0.0,
                    volume: 1.0,
                    speed: 1.0,
                    fade_in: None,
                    fade_out: None,
                    reverse: false,
                    envelope_offset: 0.0,
                    envelope_duration: None,
                }],
            })
            .expect("start");
            let mut frame = vec![0u8; (w * h * 4) as usize];
            for i in 0..total_frames {
                frame.iter_mut().for_each(|b| *b = (i % 250) as u8);
                push_stream_frame(&session, &frame).expect("push");
            }
            let final_path = PathBuf::from(finish_stream_export(&session).expect("finish"));

            let frames: u64 = ffprobe_value(&final_path, "v:0", "stream=nb_read_frames").parse().unwrap();
            assert_eq!(frames, total_frames, "fps {} frame count", fps);
            let rate = ffprobe_value(&final_path, "v:0", "stream=avg_frame_rate");
            let (num, den) = rate.split_once('/').unwrap();
            let measured = num.parse::<f64>().unwrap() / den.parse::<f64>().unwrap();
            assert!((measured - fps).abs() < 1e-6, "fps {} measured avg_frame_rate {}", fps, rate);
            let r_rate = ffprobe_value(&final_path, "v:0", "stream=r_frame_rate");
            assert_eq!(r_rate, rate, "constant frame rate expected (r == avg)");
            let a_dur: f64 = ffprobe_value(&final_path, "a:0", "stream=duration").parse().unwrap();
            let v_dur = total_frames as f64 / fps;
            // AAC frames are 1024 samples (21.3ms at 48k); allow one frame of encoder padding.
            assert!(a_dur + 1e-3 >= v_dur - 0.0214 && a_dur <= v_dur + 0.0434,
                "fps {}: audio {}s vs video {}s", fps, a_dur, v_dur);
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_audio_chain_reverse_and_speed() {
        let clip = ResolvedAudioClip {
            path: PathBuf::from("x.wav"),
            start: 1.0,
            duration: 2.0,
            source_in: 3.0,
            volume: 1.0,
            speed: 2.0,
            fade_in: None,
            fade_out: None,
            reverse: true,
            envelope_offset: 0.0,
            envelope_duration: 2.0,
        };
        let chain = build_audio_clip_chain(&clip).join(",");
        // Source window is timeline duration * speed, reversed before tempo change.
        assert!(chain.starts_with("atrim=start=3.000000:duration=4.000000,asetpts=PTS-STARTPTS,areverse,atempo=2.0"), "{}", chain);
        assert!(chain.ends_with("adelay=1000|1000,asetpts=N/SR/TB"), "{}", chain);
        let mix = build_audio_mix(&["[a0]".to_string(), "[a1]".to_string()], 2.5);
        assert!(mix.contains("alimiter") && mix.contains("apad=whole_dur=2.500000") && mix.contains("atrim=0:2.500000"), "{}", mix);
    }

    /// A reversed clip must actually play backwards: a rising chirp reversed has falling pitch,
    /// observed as the loud half moving from the end to the start for an amplitude ramp.
    #[test]
    fn test_audio_only_reverse_plays_backwards() {
        let Some(ffmpeg) = find_ffmpeg_path() else {
            return;
        };
        let dir = std::env::temp_dir().join(format!("loupe_audio_reverse_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let src = dir.join("ramp.wav");
        // Amplitude ramps up from silence to full over 1s.
        assert!(Command::new(&ffmpeg)
            .args(["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1,volume='t':eval=frame", "-ac", "1"])
            .arg(&src)
            .status()
            .unwrap()
            .success());
        let clip = |reverse| StreamAudioClip {
            file_path: src.to_string_lossy().to_string(),
            start: 0.0,
            duration: 1.0,
            source_in: 0.0,
            volume: 1.0,
            speed: 1.0,
            fade_in: None,
            fade_out: None,
            reverse,
            envelope_offset: 0.0,
            envelope_duration: None,
        };
        let rms_first_quarter = |path: &str| -> f64 {
            let out = Command::new(&ffmpeg)
                .args(["-v", "error", "-i", path, "-t", "0.25", "-f", "s16le", "-ac", "1", "-ar", "8000", "-"])
                .output()
                .unwrap();
            let samples: Vec<f64> = out.stdout.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f64).collect();
            (samples.iter().map(|s| s * s).sum::<f64>() / samples.len().max(1) as f64).sqrt()
        };
        let fwd = export_audio_only(&dir.join("fwd.wav").to_string_lossy(), "wav", 1.0, 0, &[clip(false)]).unwrap();
        let rev = export_audio_only(&dir.join("rev.wav").to_string_lossy(), "wav", 1.0, 0, &[clip(true)]).unwrap();
        let (f, r) = (rms_first_quarter(&fwd), rms_first_quarter(&rev));
        assert!(r > f * 3.0, "reversed start should be loud (fwd {:.1}, rev {:.1})", f, r);
        let _ = fs::remove_dir_all(&dir);
    }

    /// Speed-ramp segmentation sends many segments of one file: each file is opened once and
    /// split, and segment fades follow the parent clip timeline. Rendered for real with FFmpeg.
    #[test]
    fn test_segmented_clip_shares_input_and_renders() {
        let Some(ffmpeg) = find_ffmpeg_path() else {
            return;
        };
        let dir = std::env::temp_dir().join(format!("loupe_audio_segments_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let src = dir.join("src.wav");
        assert!(Command::new(&ffmpeg)
            .args(["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=330:duration=4"])
            .arg(&src)
            .status()
            .unwrap()
            .success());
        // A 2s clip ramping 1x -> 2x, cut into four 0.5s segments.
        let speeds = [1.125, 1.375, 1.625, 1.875];
        let mut source_in = 0.0;
        let segments: Vec<StreamAudioClip> = speeds
            .iter()
            .enumerate()
            .map(|(k, sp)| {
                let seg = StreamAudioClip {
                    file_path: src.to_string_lossy().to_string(),
                    start: 0.5 * k as f64,
                    duration: 0.5,
                    source_in,
                    volume: 1.0,
                    speed: *sp,
                    fade_in: Some(0.3),
                    fade_out: Some(0.3),
                    reverse: false,
                    envelope_offset: 0.5 * k as f64,
                    envelope_duration: Some(2.0),
                };
                source_in += 0.5 * sp;
                seg
            })
            .collect();
        let resolved = resolve_audio_clips(&segments);
        let graph = build_audio_graph(&resolved, 0, 2.0).join(";");
        assert_eq!(plan_audio_inputs(&resolved).0.len(), 1, "one input for all segments");
        assert!(graph.contains("asplit=4"), "{}", graph);
        assert!(graph.contains("volume='clip((t+0.500000)/0.300000,0,1)*clip((2.000000-(t+0.500000))/0.300000,0,1)':eval=frame"), "{}", graph);
        let out = export_audio_only(&dir.join("ramp.wav").to_string_lossy(), "wav", 2.0, 0, &segments)
            .expect("segmented export renders");
        let v = crate::export::validate_exported_output(&out, 2.0, false, true);
        assert!(v.valid, "{:?}", v.errors);
        assert!((v.duration_sec.unwrap() - 2.0).abs() < 0.03, "duration {:?}", v.duration_sec);
        let _ = fs::remove_dir_all(&dir);
    }
}
