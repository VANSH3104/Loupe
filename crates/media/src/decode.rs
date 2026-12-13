use std::path::{Path, PathBuf};
use std::process::Command;
use crate::cache::{calculate_file_hash, get_cache_dir, load_waveform_cache, save_waveform_cache};
use crate::probe::probe_file;

pub fn verify_binary_executable(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(path) {
            if meta.permissions().mode() & 0o111 == 0 {
                return false;
            }
        }
    }
    true
}

fn find_sidecar_binary(base_name: &str) -> Option<PathBuf> {
    let exe_dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let triple = if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        "aarch64-apple-darwin"
    } else if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
        "x86_64-apple-darwin"
    } else if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
        "x86_64-pc-windows-msvc"
    } else {
        ""
    };
    let ext = if cfg!(target_os = "windows") { ".exe" } else { "" };

    let mut names = vec![format!("{}{}", base_name, ext)];
    if !triple.is_empty() {
        names.push(format!("{}-{}{}", base_name, triple, ext));
    }

    for name in names {
        let candidate = exe_dir.join(name);
        if verify_binary_executable(&candidate) {
            return Some(candidate);
        }
    }
    None
}

pub fn find_ffmpeg_path() -> Option<PathBuf> {
    if let Ok(path) = std::env::var("FFMPEG_PATH") {
        let p = PathBuf::from(path);
        if verify_binary_executable(&p) {
            return Some(p);
        }
    }

    if let Some(sidecar) = find_sidecar_binary("ffmpeg") {
        return Some(sidecar);
    }

    let candidates = [
        "/opt/homebrew/bin/ffmpeg",
        "/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg",
        "/usr/local/opt/ffmpeg-full/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
        "C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe",
        "C:\\ffmpeg\\bin\\ffmpeg.exe",
    ];

    for candidate in candidates {
        let p = PathBuf::from(candidate);
        if verify_binary_executable(&p) {
            return Some(p);
        }
    }

    let cmd = if cfg!(target_os = "windows") { "where" } else { "which" };
    if let Ok(output) = Command::new(cmd).arg("ffmpeg").output() {
        if output.status.success() {
            let s = String::from_utf8_lossy(&output.stdout);
            let first_line = s.lines().next().unwrap_or("").trim();
            if !first_line.is_empty() {
                let p = PathBuf::from(first_line);
                if verify_binary_executable(&p) {
                    return Some(p);
                }
            }
        }
    }

    None
}

/// Demuxes and extracts the audio stream into a standalone MP3 file.
/// If already extracted and cached, returns the cached file path immediately.
pub fn extract_audio_to_mp3(file_path: &str) -> Result<String, String> {
    let path = Path::new(file_path);
    if !path.exists() {
        return Err(format!("Media file does not exist: {}", file_path));
    }

    let hash = calculate_file_hash(path);
    let audio_dir = get_cache_dir("audio");
    let mut out_path = audio_dir;
    out_path.push(format!("{}_audio.mp3", hash));

    if out_path.exists() {
        return Ok(out_path.to_string_lossy().to_string());
    }

    let ffmpeg = find_ffmpeg_path()
        .ok_or_else(|| "FFmpeg binary not found. Please install ffmpeg or set FFMPEG_PATH.".to_string())?;

    let output = Command::new(&ffmpeg)
        .arg("-y")
        .arg("-i")
        .arg(file_path)
        .arg("-vn")
        .arg("-acodec")
        .arg("libmp3lame")
        .arg("-b:a")
        .arg("192k")
        .arg(&out_path)
        .output()
        .map_err(|e| format!("Failed to run FFmpeg audio extraction: {}", e))?;

    if !output.status.success() {
        // Fallback: try default audio stream copy/transcode if libmp3lame fails
        let fallback_output = Command::new(&ffmpeg)
            .arg("-y")
            .arg("-i")
            .arg(file_path)
            .arg("-vn")
            .arg(&out_path)
            .output()
            .map_err(|e| format!("Failed to run FFmpeg fallback audio extraction: {}", e))?;

        if !fallback_output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("FFmpeg audio extraction failed: {}", err));
        }
    }

    Ok(out_path.to_string_lossy().to_string())
}

/// Extract waveform peaks (0.0 to 1.0) from an audio/video file using FFmpeg.
/// Uses content-hash disk caching so repeated calls are instant.
pub fn extract_audio_waveform(
    file_path: &str,
    points_per_second: Option<u32>,
) -> Result<Vec<f32>, String> {
    let path = Path::new(file_path);
    if !path.exists() {
        return Err(format!("Media file does not exist: {}", file_path));
    }

    let pps = points_per_second.unwrap_or(50).max(10).min(500);
    let hash = calculate_file_hash(path);
    let cache_key = format!("{}_pps{}", hash, pps);

    if let Some(cached) = load_waveform_cache(&cache_key) {
        return Ok(cached);
    }

    let ffmpeg = find_ffmpeg_path()
        .ok_or_else(|| "FFmpeg binary not found. Please install ffmpeg or set FFMPEG_PATH.".to_string())?;

    // Downsample to 8kHz mono 32-bit float PCM
    const SAMPLE_RATE: u32 = 8000;
    let output = Command::new(&ffmpeg)
        .arg("-v")
        .arg("error")
        .arg("-i")
        .arg(file_path)
        .arg("-ac")
        .arg("1")
        .arg("-ar")
        .arg(SAMPLE_RATE.to_string())
        .arg("-f")
        .arg("f32le")
        .arg("-")
        .output()
        .map_err(|e| format!("Failed to execute FFmpeg for waveform: {}", e))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("FFmpeg waveform extraction failed: {}", err));
    }

    let bytes = output.stdout;
    if bytes.is_empty() || bytes.len() % 4 != 0 {
        return Ok(Vec::new());
    }

    let num_samples = bytes.len() / 4;
    let samples_per_point = ((SAMPLE_RATE as f64) / (pps as f64)).round() as usize;
    let samples_per_point = samples_per_point.max(1);

    let mut peaks = Vec::with_capacity(num_samples / samples_per_point + 1);

    let mut i = 0;
    while i < num_samples {
        let end = (i + samples_per_point).min(num_samples);
        let mut max_val: f32 = 0.0;

        for s_idx in i..end {
            let offset = s_idx * 4;
            let sample = f32::from_le_bytes([
                bytes[offset],
                bytes[offset + 1],
                bytes[offset + 2],
                bytes[offset + 3],
            ]);
            let abs_val = sample.abs();
            if abs_val > max_val {
                max_val = abs_val;
            }
        }

        peaks.push(max_val.min(1.0));
        i += samples_per_point;
    }

    let _ = save_waveform_cache(&cache_key, &peaks);
    Ok(peaks)
}

/// Extract a single video frame as a JPEG byte buffer at a given timestamp.
pub fn extract_video_frame_jpeg(
    file_path: &str,
    timestamp: f64,
    width: Option<u32>,
    height: Option<u32>,
) -> Result<Vec<u8>, String> {
    let path = Path::new(file_path);
    if !path.exists() {
        return Err(format!("Media file does not exist: {}", file_path));
    }

    let ffmpeg = find_ffmpeg_path()
        .ok_or_else(|| "FFmpeg binary not found. Please install ffmpeg or set FFMPEG_PATH.".to_string())?;

    let mut cmd = Command::new(&ffmpeg);
    cmd.arg("-ss")
        .arg(format!("{:.3}", timestamp))
        .arg("-i")
        .arg(file_path)
        .arg("-vframes")
        .arg("1");

    if let (Some(w), Some(h)) = (width, height) {
        cmd.arg("-vf").arg(format!("scale={}:{}", w, h));
    } else if let Some(w) = width {
        cmd.arg("-vf").arg(format!("scale={}:-2", w));
    } else if let Some(h) = height {
        cmd.arg("-vf").arg(format!("scale=-2:{}", h));
    }

    cmd.arg("-f").arg("image2").arg("-c:v").arg("mjpeg").arg("-");

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to execute FFmpeg for frame extraction: {}", e))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("FFmpeg frame extraction failed: {}", err));
    }

    Ok(output.stdout)
}

/// Generate a single poster thumbnail image for a video asset and cache it as a JPEG.
pub fn generate_poster_thumbnail(file_path: &str) -> Result<String, String> {
    let hash = calculate_file_hash(Path::new(file_path));
    let thumb_dir = get_cache_dir("thumbnails");
    let mut out_path = thumb_dir;
    out_path.push(format!("{}_poster.jpg", hash));

    if out_path.exists() {
        return Ok(out_path.to_string_lossy().to_string());
    }

    let meta = probe_file(file_path)?;
    let timestamp = (meta.duration * 0.1).min(1.0).max(0.0);
    let jpeg_bytes = extract_video_frame_jpeg(file_path, timestamp, Some(360), Some(202))?;
    std::fs::write(&out_path, jpeg_bytes).map_err(|e| e.to_string())?;

    Ok(out_path.to_string_lossy().to_string())
}

/// Generate filmstrip thumbnails distributed along the media duration and cache them.
/// Returns paths to saved thumbnail images.
pub fn generate_filmstrip_thumbnails(
    file_path: &str,
    count: u32,
    width: u32,
    height: u32,
) -> Result<Vec<String>, String> {
    let meta = probe_file(file_path)?;
    if !meta.has_video || meta.duration <= 0.0 {
        return Ok(Vec::new());
    }

    let count = count.max(1).min(60);
    let hash = calculate_file_hash(Path::new(file_path));
    let thumb_dir = get_cache_dir("thumbnails");

    let mut thumb_paths = Vec::with_capacity(count as usize);

    for i in 0..count {
        let thumb_filename = format!("{}_strip_{}x{}_{}.jpg", hash, width, height, i);
        let mut out_path = thumb_dir.clone();
        out_path.push(thumb_filename);

        if out_path.exists() {
            thumb_paths.push(out_path.to_string_lossy().to_string());
            continue;
        }

        let time = (i as f64 + 0.5) * (meta.duration / count as f64);
        if let Ok(jpeg_bytes) = extract_video_frame_jpeg(file_path, time, Some(width), Some(height)) {
            let _ = std::fs::write(&out_path, jpeg_bytes);
            thumb_paths.push(out_path.to_string_lossy().to_string());
        }
    }

    Ok(thumb_paths)
}
