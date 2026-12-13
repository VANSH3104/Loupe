use std::path::{Path, PathBuf};
use std::process::Command;
use crate::cache::{calculate_file_hash, get_app_data_dir};
use crate::decode::find_ffmpeg_path;

pub fn get_proxy_dir() -> PathBuf {
    let mut dir = get_app_data_dir();
    dir.push("proxies");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub struct ProxyOptions {
    pub target_height: u32,
    pub target_fps: u32,
    pub video_bitrate_kbps: u32,
}

impl Default for ProxyOptions {
    fn default() -> Self {
        Self {
            target_height: 720,
            target_fps: 30,
            video_bitrate_kbps: 2500,
        }
    }
}

/// Transcode an input video to an edit-friendly proxy file (720p, constant 30fps H.264 / AAC).
/// Reuses existing proxy if already generated.
pub fn generate_proxy_media(
    file_path: &str,
    options: Option<ProxyOptions>,
) -> Result<String, String> {
    let path = Path::new(file_path);
    if !path.exists() {
        return Err(format!("Media file does not exist: {}", file_path));
    }

    let opts = options.unwrap_or_default();
    let hash = calculate_file_hash(path);
    let proxy_filename = format!("{}_proxy_{}p.mp4", hash, opts.target_height);
    let mut out_path = get_proxy_dir();
    out_path.push(proxy_filename);

    if out_path.exists() {
        return Ok(out_path.to_string_lossy().to_string());
    }

    let ffmpeg = find_ffmpeg_path()
        .ok_or_else(|| "FFmpeg binary not found. Please install ffmpeg or set FFMPEG_PATH.".to_string())?;

    let mut cmd = Command::new(&ffmpeg);
    cmd.arg("-y");

    // Add hardware acceleration if on macOS
    #[cfg(target_os = "macos")]
    {
        cmd.arg("-hwaccel").arg("videotoolbox");
    }

    cmd.arg("-i").arg(file_path);

    // Scale to target height preserving aspect ratio, ensure even dimensions
    let scale_filter = format!("scale=-2:{},fps={}", opts.target_height, opts.target_fps);
    cmd.arg("-vf").arg(scale_filter);

    // Video codec and fast encoding preset
    #[cfg(target_os = "macos")]
    {
        cmd.arg("-c:v").arg("h264_videotoolbox");
        cmd.arg("-b:v").arg(format!("{}k", opts.video_bitrate_kbps));
    }
    #[cfg(not(target_os = "macos"))]
    {
        cmd.arg("-c:v").arg("libx264");
        cmd.arg("-preset").arg("veryfast");
        cmd.arg("-crf").arg("24");
    }

    // Audio encoding: 128k stereo AAC
    cmd.arg("-c:a")
        .arg("aac")
        .arg("-b:a")
        .arg("128k")
        .arg("-ac")
        .arg("2")
        .arg("-movflags")
        .arg("+faststart")
        .arg(&out_path);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to run FFmpeg proxy transcode: {}", e))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("FFmpeg proxy generation failed: {}", err));
    }

    Ok(out_path.to_string_lossy().to_string())
}
