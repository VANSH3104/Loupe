use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoStreamInfo {
    pub index: usize,
    pub codec: String,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub pix_fmt: String,
    pub bit_rate: Option<u64>,
    pub duration: f64,
    pub nb_frames: Option<u64>,
    pub is_vfr: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioStreamInfo {
    pub index: usize,
    pub codec: String,
    pub sample_rate: u32,
    pub channels: u16,
    pub channel_layout: Option<String>,
    pub bit_rate: Option<u64>,
    pub duration: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleStreamInfo {
    pub index: usize,
    pub codec: String,
    pub language: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaMetadata {
    pub file_path: String,
    pub format_name: String,
    pub duration: f64,
    pub size_bytes: u64,
    pub bit_rate: Option<u64>,
    pub video_streams: Vec<VideoStreamInfo>,
    pub audio_streams: Vec<AudioStreamInfo>,
    pub subtitle_streams: Vec<SubtitleStreamInfo>,
    pub has_video: bool,
    pub has_audio: bool,
    pub is_vfr: bool,
    pub primary_video: Option<VideoStreamInfo>,
    pub primary_audio: Option<AudioStreamInfo>,
}

pub fn find_ffprobe_path() -> Option<PathBuf> {
    if let Ok(path) = std::env::var("FFPROBE_PATH") {
        let p = PathBuf::from(path);
        if p.exists() {
            return Some(p);
        }
    }

    let candidates = [
        "/opt/homebrew/bin/ffprobe",
        "/usr/local/bin/ffprobe",
        "/usr/bin/ffprobe",
        "C:\\ProgramData\\chocolatey\\bin\\ffprobe.exe",
        "C:\\ffmpeg\\bin\\ffprobe.exe",
    ];

    for candidate in candidates {
        let p = PathBuf::from(candidate);
        if p.exists() {
            return Some(p);
        }
    }

    // Try finding via `which ffprobe` / `where ffprobe`
    let cmd = if cfg!(target_os = "windows") { "where" } else { "which" };
    if let Ok(output) = Command::new(cmd).arg("ffprobe").output() {
        if output.status.success() {
            let s = String::from_utf8_lossy(&output.stdout);
            let first_line = s.lines().next().unwrap_or("").trim();
            if !first_line.is_empty() {
                let p = PathBuf::from(first_line);
                if p.exists() {
                    return Some(p);
                }
            }
        }
    }

    None
}

fn parse_fraction(s: &str) -> Option<f64> {
    let parts: Vec<&str> = s.split('/').collect();
    if parts.len() == 2 {
        let num: f64 = parts[0].trim().parse().ok()?;
        let den: f64 = parts[1].trim().parse().ok()?;
        if den != 0.0 {
            return Some(num / den);
        }
    } else if let Ok(val) = s.trim().parse::<f64>() {
        return Some(val);
    }
    None
}

/// Probes a media file using ffprobe CLI with JSON output
pub fn probe_file<P: AsRef<Path>>(path: P) -> Result<MediaMetadata, String> {
    let path_ref = path.as_ref();
    if !path_ref.exists() {
        return Err(format!("Media file does not exist: {:?}", path_ref));
    }

    let ffprobe = find_ffprobe_path().ok_or_else(|| {
        "FFprobe executable not found on host. Install FFmpeg (e.g. brew install ffmpeg) or set FFPROBE_PATH.".to_string()
    })?;

    let output = Command::new(&ffprobe)
        .arg("-v")
        .arg("quiet")
        .arg("-print_format")
        .arg("json")
        .arg("-show_format")
        .arg("-show_streams")
        .arg(path_ref.as_os_str())
        .output()
        .map_err(|e| format!("Failed to execute ffprobe: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("FFprobe failed: {}", stderr));
    }

    let json_val: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("Failed to parse FFprobe JSON: {}", e))?;

    let format_obj = json_val.get("format").ok_or("Missing 'format' in FFprobe JSON")?;
    let format_name = format_obj.get("format_name").and_then(|v| v.as_str()).unwrap_or("unknown").to_string();
    let duration: f64 = format_obj
        .get("duration")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse().ok())
        .unwrap_or(0.0);
    let size_bytes: u64 = format_obj
        .get("size")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse().ok())
        .or_else(|| {
            std::fs::metadata(path_ref).ok().map(|m| m.len())
        })
        .unwrap_or(0);
    let bit_rate: Option<u64> = format_obj
        .get("bit_rate")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse().ok());

    let mut video_streams = Vec::new();
    let mut audio_streams = Vec::new();
    let mut subtitle_streams = Vec::new();
    let mut is_vfr = false;

    if let Some(streams_arr) = json_val.get("streams").and_then(|v| v.as_array()) {
        for s in streams_arr {
            let codec_type = s.get("codec_type").and_then(|v| v.as_str()).unwrap_or("");
            let index = s.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let codec = s.get("codec_name").and_then(|v| v.as_str()).unwrap_or("unknown").to_string();

            if codec_type == "video" {
                let width = s.get("width").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                let height = s.get("height").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                let pix_fmt = s.get("pix_fmt").and_then(|v| v.as_str()).unwrap_or("unknown").to_string();
                
                let r_fps = s.get("r_frame_rate").and_then(|v| v.as_str()).and_then(parse_fraction).unwrap_or(30.0);
                let avg_fps = s.get("avg_frame_rate").and_then(|v| v.as_str()).and_then(parse_fraction).unwrap_or(r_fps);
                let fps = if avg_fps > 0.0 { avg_fps } else { r_fps };

                let stream_vfr = (r_fps - avg_fps).abs() > 0.05 && avg_fps > 0.0;
                if stream_vfr {
                    is_vfr = true;
                }

                let s_duration: f64 = s.get("duration")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(duration);

                let nb_frames = s.get("nb_frames")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse().ok());

                let stream_bitrate = s.get("bit_rate")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse().ok());

                video_streams.push(VideoStreamInfo {
                    index,
                    codec,
                    width,
                    height,
                    fps,
                    pix_fmt,
                    bit_rate: stream_bitrate,
                    duration: s_duration,
                    nb_frames,
                    is_vfr: stream_vfr,
                });
            } else if codec_type == "audio" {
                let sample_rate: u32 = s.get("sample_rate")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(48000);
                let channels = s.get("channels").and_then(|v| v.as_u64()).unwrap_or(2) as u16;
                let channel_layout = s.get("channel_layout").and_then(|v| v.as_str()).map(|s| s.to_string());
                let s_duration: f64 = s.get("duration")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(duration);
                let stream_bitrate = s.get("bit_rate")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse().ok());

                audio_streams.push(AudioStreamInfo {
                    index,
                    codec,
                    sample_rate,
                    channels,
                    channel_layout,
                    bit_rate: stream_bitrate,
                    duration: s_duration,
                });
            } else if codec_type == "subtitle" {
                let language = s.get("tags")
                    .and_then(|t| t.get("language"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());

                subtitle_streams.push(SubtitleStreamInfo {
                    index,
                    codec,
                    language,
                });
            }
        }
    }

    let has_video = !video_streams.is_empty();
    let has_audio = !audio_streams.is_empty();
    let primary_video = video_streams.first().cloned();
    let primary_audio = audio_streams.first().cloned();

    Ok(MediaMetadata {
        file_path: path_ref.to_string_lossy().to_string(),
        format_name,
        duration,
        size_bytes,
        bit_rate,
        video_streams,
        audio_streams,
        subtitle_streams,
        has_video,
        has_audio,
        is_vfr,
        primary_video,
        primary_audio,
    })
}
