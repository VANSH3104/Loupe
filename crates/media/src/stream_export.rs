use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::JoinHandle;

use serde::{Deserialize, Serialize};

use crate::decode::find_ffmpeg_path;
use crate::export::{build_temp_export_path, expand_output_path};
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

struct StreamExportSession {
    child: Mutex<Child>,
    tx: Mutex<Option<SyncSender<Vec<u8>>>>,
    writer_handle: Mutex<Option<JoinHandle<Result<(), String>>>>,
    stderr_handle: Mutex<Option<JoinHandle<String>>>,
    output_path: PathBuf,
    temp_path: PathBuf,
    expected_frame_bytes: usize,
    expected_total_frames: u64,
    frames_written: AtomicU64,
    writer_error: Arc<Mutex<Option<String>>>,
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

fn build_atempo_filters(speed: f64) -> Vec<String> {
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
}

fn resolve_audio_clips(clips: &[StreamAudioClip]) -> Vec<ResolvedAudioClip> {
    let mut resolved = Vec::new();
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
        let has_audio = probe_file(&path)
            .map(|meta| meta.has_audio)
            .unwrap_or(false);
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
        });
    }
    resolved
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
        let mut mixed_labels = Vec::with_capacity(audio_clips.len());
        for (idx, clip) in audio_clips.iter().enumerate() {
            let in_idx = idx + 1;
            let src_duration = (clip.duration * clip.speed).max(0.001);
            let delay_ms = (clip.start * 1000.0).round() as u64;

            let mut chain = vec![
                format!("atrim=start={:.3}:duration={:.3}", clip.source_in, src_duration),
                "asetpts=PTS-STARTPTS".to_string(),
            ];
            chain.extend(build_atempo_filters(clip.speed));
            chain.push("aresample=48000".to_string());
            chain.push("aformat=sample_fmts=fltp:channel_layouts=stereo".to_string());
            chain.push(format!("volume={:.3}", clip.volume));

            if let Some(fi) = clip.fade_in {
                if fi.is_finite() && fi > 0.02 {
                    chain.push(format!("afade=t=in:st=0:d={:.3}", fi.min(clip.duration)));
                }
            }
            if let Some(fo) = clip.fade_out {
                if fo.is_finite() && fo > 0.02 {
                    let st = (clip.duration - fo).max(0.0);
                    chain.push(format!("afade=t=out:st={:.3}:d={:.3}", st, fo.min(clip.duration)));
                }
            }
            if delay_ms > 0 {
                chain.push(format!("adelay={}|{}", delay_ms, delay_ms));
            }

            let label = format!("a{}", idx);
            parts.push(format!("[{}:a]{}[{}]", in_idx, chain.join(","), label));
            mixed_labels.push(format!("[{}]", label));
        }

        let mut mix_chain = format!(
            "{}amix=inputs={}:dropout_transition=0:normalize=0",
            mixed_labels.join(""),
            audio_clips.len()
        );
        if audio_clips.len() > 1 {
            mix_chain.push_str(",alimiter=limit=0.98");
        }
        if total_duration_sec.is_finite() && total_duration_sec > 0.05 {
            mix_chain.push_str(&format!(
                ",apad=whole_dur={:.3},atrim=0:{:.3},asetpts=PTS-STARTPTS",
                total_duration_sec, total_duration_sec
            ));
        }
        mix_chain.push_str("[aout]");
        parts.push(mix_chain);
    }

    parts.join(";")
}

pub fn start_stream_export(config: &StreamExportConfig) -> Result<String, String> {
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
    let expected_duration = if config.duration_sec.is_finite() && config.duration_sec > 0.0 {
        config.duration_sec
    } else if config.total_frames > 0 {
        config.total_frames as f64 / config.fps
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
    cmd.arg("-y")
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

    for clip in &resolved_audio {
        cmd.arg("-i").arg(&clip.path);
    }

    cmd.arg("-filter_complex")
        .arg(&filter_complex)
        .arg("-map")
        .arg("[vout]");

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
                cmd.arg("-c:v")
                    .arg("h264_videotoolbox")
                    .arg("-allow_sw")
                    .arg("1")
                    .arg("-realtime")
                    .arg("false")
                    .arg("-profile:v")
                    .arg("high")
                    .arg("-level:v")
                    .arg("5.2")
                    .arg("-pix_fmt")
                    .arg("yuv420p");
                // h264_videotoolbox does not support -crf, so 0 falls back to 8000k.
                let kbps = if config.video_bitrate_kbps > 0 {
                    config.video_bitrate_kbps
                } else {
                    8000
                };
                cmd.arg("-b:v").arg(format!("{}k", kbps));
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
            cmd.arg("-movflags").arg("+faststart");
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
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn FFmpeg ({}): {}", ffmpeg.display(), e))?;

    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Failed to open FFmpeg stdin pipe".to_string())?;
    let mut buffered_stdin = std::io::BufWriter::with_capacity(4 * 1024 * 1024, stdin);
    let stderr_handle = child.stderr.take().map(|mut stderr| {
        std::thread::spawn(move || {
            let mut buf = String::new();
            let _ = stderr.read_to_string(&mut buf);
            buf
        })
    });

    let expected_frame_bytes = (config.width as usize)
        .checked_mul(config.height as usize)
        .and_then(|px| px.checked_mul(4))
        .ok_or_else(|| "Frame byte size overflow".to_string())?;

    let (tx, rx) = sync_channel::<Vec<u8>>(6);
    let writer_error: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
    let writer_error_clone = Arc::clone(&writer_error);
    let writer_handle = std::thread::spawn(move || -> Result<(), String> {
        while let Ok(frame) = rx.recv() {
            if let Err(e) = buffered_stdin.write_all(&frame) {
                let msg = e.to_string();
                *writer_error_clone.lock().unwrap_or_else(|p| p.into_inner()) = Some(msg.clone());
                return Err(msg);
            }
        }
        let _ = buffered_stdin.flush();
        drop(buffered_stdin);
        Ok(())
    });

    let session = Arc::new(StreamExportSession {
        child: Mutex::new(child),
        tx: Mutex::new(Some(tx)),
        writer_handle: Mutex::new(Some(writer_handle)),
        stderr_handle: Mutex::new(stderr_handle),
        output_path,
        temp_path,
        expected_frame_bytes,
        expected_total_frames: config.total_frames,
        frames_written: AtomicU64::new(0),
        writer_error,
    });

    lock_sessions().insert(session_id.clone(), session);
    Ok(session_id)
}

pub fn push_stream_frame(session_id: &str, rgba_bytes: &[u8]) -> Result<(), String> {
    push_stream_frame_owned(session_id, rgba_bytes.to_vec())
}

pub fn push_stream_frame_owned(session_id: &str, rgba_bytes: Vec<u8>) -> Result<(), String> {
    let session = {
        let sessions = lock_sessions();
        sessions
            .get(session_id)
            .cloned()
            .ok_or_else(|| format!("Unknown export session '{}'", session_id))?
    };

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
    let session = lock_sessions()
        .remove(session_id)
        .ok_or_else(|| format!("Unknown export session '{}'", session_id))?;

    drop(session.tx.lock().unwrap_or_else(|p| p.into_inner()).take());

    if let Some(wh) = session.writer_handle.lock().unwrap_or_else(|p| p.into_inner()).take() {
        if let Ok(Err(err)) = wh.join() {
            let mut child = session.child.lock().unwrap_or_else(|p| p.into_inner());
            let _ = child.kill();
            let _ = child.wait();
            let stderr = session
                .stderr_handle
                .lock()
                .unwrap_or_else(|p| p.into_inner())
                .take()
                .and_then(|h| h.join().ok())
                .unwrap_or_default();
            let _ = fs::remove_file(&session.temp_path);
            return Err(if stderr.trim().is_empty() {
                format!("Failed writing frames to FFmpeg: {}", err)
            } else {
                format!("Failed writing frames to FFmpeg: {}\n{}", err, stderr.trim())
            });
        }
    }

    let status = session
        .child
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .wait()
        .map_err(|e| format!("Failed waiting for FFmpeg: {}", e))?;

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

    let temp_path = build_temp_export_path(&final_path, &generate_session_id());

    let mut filter_parts = Vec::new();
    let mut mixed_labels = Vec::with_capacity(resolved_audio.len());
    for (idx, clip) in resolved_audio.iter().enumerate() {
        let src_duration = (clip.duration * clip.speed).max(0.001);
        let delay_ms = (clip.start * 1000.0).round() as u64;
        let mut chain = vec![
            format!("atrim=start={:.3}:duration={:.3}", clip.source_in, src_duration),
            "asetpts=PTS-STARTPTS".to_string(),
        ];
        chain.extend(build_atempo_filters(clip.speed));
        chain.push("aresample=48000".to_string());
        chain.push("aformat=sample_fmts=fltp:channel_layouts=stereo".to_string());
        chain.push(format!("volume={:.3}", clip.volume));
        if let Some(fi) = clip.fade_in {
            if fi.is_finite() && fi > 0.02 {
                chain.push(format!("afade=t=in:st=0:d={:.3}", fi.min(clip.duration)));
            }
        }
        if let Some(fo) = clip.fade_out {
            if fo.is_finite() && fo > 0.02 {
                let st = (clip.duration - fo).max(0.0);
                chain.push(format!("afade=t=out:st={:.3}:d={:.3}", st, fo.min(clip.duration)));
            }
        }
        if delay_ms > 0 {
            chain.push(format!("adelay={}|{}", delay_ms, delay_ms));
        }
        let label = format!("a{}", idx);
        filter_parts.push(format!("[{}:a]{}[{}]", idx, chain.join(","), label));
        mixed_labels.push(format!("[{}]", label));
    }

    let mut mix_chain = format!(
        "{}amix=inputs={}:dropout_transition=0:normalize=0",
        mixed_labels.join(""),
        resolved_audio.len()
    );
    if duration_sec.is_finite() && duration_sec > 0.05 {
        mix_chain.push_str(&format!(",atrim=0:{:.3},asetpts=PTS-STARTPTS", duration_sec));
    }
    mix_chain.push_str("[aout]");
    filter_parts.push(mix_chain);

    let mut cmd = Command::new(&ffmpeg);
    cmd.arg("-y");
    for clip in &resolved_audio {
        cmd.arg("-i").arg(&clip.path);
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

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to spawn FFmpeg ({}): {}", ffmpeg.display(), e))?;

    if !output.status.success() {
        let _ = fs::remove_file(&temp_path);
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "FFmpeg audio export exited with status {}:\n{}",
            output.status,
            stderr.trim()
        ));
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
}
