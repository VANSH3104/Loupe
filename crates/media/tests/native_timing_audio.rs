//! Real-FFmpeg checks of the native export path: clip placement in time and embedded audio.

use ai_editor_media::{
    get_ffmpeg_runtime_status, probe_file, render_timeline_job, ExportSettings, NleTimeline,
};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::process::Command;

fn ffmpeg() -> Option<String> {
    let runtime = get_ffmpeg_runtime_status();
    if runtime.available && runtime.ffprobe_available {
        return runtime.ffmpeg_path;
    }
    assert_ne!(
        std::env::var("LOUPE_REQUIRE_FFMPEG").as_deref(),
        Ok("1"),
        "FFmpeg/FFprobe are required but unavailable"
    );
    None
}

fn run(ffmpeg: &str, args: &[&str], output: &Path) {
    let status = Command::new(ffmpeg)
        .args(args)
        .arg(output)
        .status()
        .expect("run ffmpeg");
    assert!(status.success(), "ffmpeg fixture failed");
}

/// 320x180, red for the first second then blue, with a tone.
fn red_then_blue_with_tone(ffmpeg: &str, dir: &Path) -> PathBuf {
    let path = dir.join("source.mp4");
    run(
        ffmpeg,
        &[
            "-y", "-f", "lavfi", "-i", "color=c=red:s=320x180:r=30:d=1", "-f", "lavfi", "-i",
            "color=c=blue:s=320x180:r=30:d=1", "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
            "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v]", "-map", "[v]", "-map", "2:a",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
        ],
        &path,
    );
    path
}

fn export_one_clip_at_one_second(dir: &Path, source: &Path, muted: bool) -> PathBuf {
    let timeline: NleTimeline = serde_json::from_value(json!({
        "id": "tl",
        "name": "tl",
        "timebase_fps": 30.0,
        "tracks": [{
            "id": "v1", "name": "V1", "track_type": "video", "index": 0,
            "muted": false, "solo": false, "locked": false, "visible": true, "volume": 1.0
        }],
        "clips": { "c1": {
            "id": "c1", "name": "c1", "asset_id": "a1", "track_id": "v1", "clip_type": "video",
            "timeline_range": { "start": 1.0, "duration": 2.0 },
            "source_range": { "start": 0.0, "duration": 2.0 },
            "speed": 1.0, "volume": 1.0, "linked_clip_id": null, "color": "#000000",
            "muted": muted, "disabled": false, "file_path": source.to_string_lossy()
        }}
    }))
    .expect("timeline");
    let output = dir.join(format!("out_{muted}.mp4"));
    let settings: ExportSettings = serde_json::from_value(json!({
        "output_path": output.to_string_lossy(),
        "width": 320, "height": 180, "fps": 30.0,
        "video_codec": "libx264", "audio_codec": "aac",
        "video_bitrate_kbps": 2000, "audio_bitrate_kbps": 128
    }))
    .expect("settings");
    render_timeline_job(&format!("native-{}", output.display()), &timeline, &settings).expect("render");
    output
}

fn rgb_at(ffmpeg: &str, video: &Path, seconds: &str) -> [u8; 3] {
    let out = Command::new(ffmpeg)
        .args(["-ss", seconds, "-i"])
        .arg(video)
        .args(["-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
        .output()
        .expect("read frame");
    [out.stdout[0], out.stdout[1], out.stdout[2]]
}

fn work_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("loupe_native_{name}_{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("work dir");
    dir
}

#[test]
fn clip_placed_later_on_the_timeline_plays_from_its_first_frame() {
    let Some(ffmpeg) = ffmpeg() else { return };
    let dir = work_dir("timing");
    let source = red_then_blue_with_tone(&ffmpeg, &dir);
    let out = export_one_clip_at_one_second(&dir, &source, false);

    let early = rgb_at(&ffmpeg, &out, "1.5");
    let late = rgb_at(&ffmpeg, &out, "2.5");
    let _ = std::fs::remove_dir_all(&dir);
    assert!(early[0] > 180 && early[2] < 80, "t=1.5 should be red, got {early:?}");
    assert!(late[2] > 180 && late[0] < 80, "t=2.5 should be blue, got {late:?}");
}

#[test]
fn video_clip_audio_is_exported_unless_the_clip_is_muted() {
    let Some(ffmpeg) = ffmpeg() else { return };
    let dir = work_dir("audio");
    let source = red_then_blue_with_tone(&ffmpeg, &dir);

    let audible = probe_file(export_one_clip_at_one_second(&dir, &source, false)).expect("probe");
    assert!(audible.has_audio, "the clip's own audio is missing from the export");
    let silent = probe_file(export_one_clip_at_one_second(&dir, &source, true)).expect("probe");
    let _ = std::fs::remove_dir_all(&dir);
    assert!(!silent.has_audio, "a muted clip must not contribute audio");
}
