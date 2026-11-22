use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;
use crate::decode::find_ffmpeg_path;
use crate::timeline::{NleTimeline, TrackType};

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
    let ffmpeg = find_ffmpeg_path()
        .ok_or_else(|| "FFmpeg binary not found. Please install ffmpeg or set FFMPEG_PATH.".to_string())?;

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
    let mut input_index = 0usize;
    let mut video_input_indices = Vec::new();
    let mut audio_input_indices = Vec::new();

    for vc in &video_clips {
        cmd.arg("-i").arg(vc.file_path.as_ref().unwrap());
        video_input_indices.push(input_index);
        input_index += 1;
    }

    for ac in &audio_clips {
        cmd.arg("-i").arg(ac.file_path.as_ref().unwrap());
        audio_input_indices.push(input_index);
        input_index += 1;
    }

    let mut filtergraph_parts = Vec::new();
    let total_duration = timeline.total_duration().max(0.1);

    // 1. Process Video Clips
    let mut final_video_label = "vout".to_string();
    if !video_clips.is_empty() {
        // Base black background canvas
        let base_canvas = format!(
            "color=c=black:s={}x{}:r={}:d={}[base_v]",
            settings.width, settings.height, settings.fps, total_duration
        );
        filtergraph_parts.push(base_canvas);

        let mut current_bg = "base_v".to_string();

        for (idx, clip) in video_clips.iter().enumerate() {
            let in_idx = video_input_indices[idx];
            let v_label = format!("v{}", idx);
            let next_bg = format!("bg{}", idx);

            let src_in = clip.source_range.start;
            let duration = clip.source_range.duration;
            let tl_in = clip.timeline_range.start;

            // Trim, reset pts, scale to fit within canvas with black bars
            let trim_filter = format!(
                "[{}:v]trim=start={:.3}:duration={:.3},setpts=PTS-STARTPTS,scale={}:{}:force_original_aspect_ratio=decrease,fps={}[{}]",
                in_idx, src_in, duration, settings.width, settings.height, settings.fps, v_label
            );
            filtergraph_parts.push(trim_filter);

            // Overlay onto background at timeline start time
            let overlay_filter = format!(
                "[{}][{}]overlay=x=(W-w)/2:y=(H-h)/2:enable='between(t,{:.3},{:.3})'[{}]",
                current_bg, v_label, tl_in, tl_in + duration, next_bg
            );
            filtergraph_parts.push(overlay_filter);
            current_bg = next_bg;
        }

        final_video_label = current_bg;
    } else {
        // Only audio: generate black video
        let base_canvas = format!(
            "color=c=black:s={}x{}:r={}:d={}[vout]",
            settings.width, settings.height, settings.fps, total_duration
        );
        filtergraph_parts.push(base_canvas);
    }

    // 2. Process Audio Clips
    let mut has_audio_stream = false;
    let final_audio_label = "aout".to_string();

    if !audio_clips.is_empty() {
        let mut mixed_labels = Vec::new();

        for (idx, clip) in audio_clips.iter().enumerate() {
            let in_idx = audio_input_indices[idx];
            let a_label = format!("a{}", idx);
            let src_in = clip.source_range.start;
            let duration = clip.source_range.duration;
            let delay_ms = (clip.timeline_range.start * 1000.0).round() as u64;
            let vol = clip.volume;

            let filter = format!(
                "[{}:a]atrim=start={:.3}:duration={:.3},asetpts=PTS-STARTPTS,volume={:.2},adelay={}|{}[{}]",
                in_idx, src_in, duration, vol, delay_ms, delay_ms, a_label
            );
            filtergraph_parts.push(filter);
            mixed_labels.push(format!("[{}]", a_label));
        }

        let amix_filter = format!(
            "{}amix=inputs={}:dropout_transition=0:normalize=0[aout]",
            mixed_labels.join(""),
            audio_clips.len()
        );
        filtergraph_parts.push(amix_filter);
        has_audio_stream = true;
    }

    let filtergraph = filtergraph_parts.join(";");
    cmd.arg("-filter_complex").arg(filtergraph);
    cmd.arg("-map").arg(format!("[{}]", final_video_label));

    if has_audio_stream {
        cmd.arg("-map").arg(format!("[{}]", final_audio_label));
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

    cmd.arg("-t").arg(format!("{:.3}", total_duration));
    cmd.arg(&settings.output_path);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to run FFmpeg timeline export: {}", e))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("FFmpeg export render failed: {}", err));
    }

    Ok(settings.output_path.clone())
}
