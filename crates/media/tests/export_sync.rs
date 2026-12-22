//! Real-FFmpeg checks of what an export must get right: constant frame rate, A/V sync,
//! speed and reverse, Stage slot placement, progress events and cancellation.

use ai_editor_media::{
    export_audio_only, export_audio_only_job, find_ffmpeg_path, finish_stream_export,
    push_stream_frame, render_timeline_job_with_progress, request_export_cancel,
    start_stream_export_with_progress, ExportProgress, ExportSettings, NleTimeline, ProgressFn,
    StreamAudioClip, StreamExportConfig,
};
use ai_editor_media::probe::find_ffprobe_path;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard};

/// `request_export_cancel` cancels every running job, so job-based tests run one at a time.
static JOBS: Mutex<()> = Mutex::new(());

fn jobs_lock() -> MutexGuard<'static, ()> {
    JOBS.lock().unwrap_or_else(|p| p.into_inner())
}

fn ffmpeg() -> Option<PathBuf> {
    match (find_ffmpeg_path(), find_ffprobe_path()) {
        (Some(f), Some(_)) => Some(f),
        _ => {
            assert_ne!(
                std::env::var("LOUPE_REQUIRE_FFMPEG").as_deref(),
                Ok("1"),
                "FFmpeg/FFprobe are required but unavailable"
            );
            None
        }
    }
}

struct WorkDir(PathBuf);

impl WorkDir {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("loupe_sync_{name}_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("work dir");
        Self(dir)
    }
    fn file(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }
}

impl Drop for WorkDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn run(ffmpeg: &Path, args: &[&str], output: &Path) {
    let status = Command::new(ffmpeg)
        .args(["-y", "-v", "error"])
        .args(args)
        .arg(output)
        .status()
        .expect("run ffmpeg");
    assert!(status.success(), "ffmpeg fixture failed: {args:?}");
}

/// 2 s of silence with a 1 kHz burst from 0.5 s to 0.7 s.
fn burst_wav(ffmpeg: &Path, dir: &WorkDir) -> PathBuf {
    let path = dir.file("burst.wav");
    run(
        ffmpeg,
        &["-f", "lavfi", "-i", "aevalsrc='if(between(t,0.5,0.7),0.8*sin(2*PI*1000*t),0)':s=48000:d=2"],
        &path,
    );
    path
}

/// First and last instants (seconds) at which the decoded audio is audible.
fn audible_span(ffmpeg: &Path, path: &Path) -> (f64, f64) {
    let out = Command::new(ffmpeg)
        .args(["-v", "error", "-i"])
        .arg(path)
        .args(["-vn", "-f", "s16le", "-ac", "1", "-ar", "8000", "-"])
        .output()
        .expect("decode audio");
    let loud: Vec<usize> = out
        .stdout
        .chunks_exact(2)
        .enumerate()
        .filter(|(_, b)| i16::from_le_bytes([b[0], b[1]]).unsigned_abs() > 4000)
        .map(|(i, _)| i)
        .collect();
    assert!(!loud.is_empty(), "no audible audio in {}", path.display());
    (loud[0] as f64 / 8000.0, *loud.last().unwrap() as f64 / 8000.0)
}

fn assert_near(actual: f64, expected: f64, tolerance: f64, what: &str) {
    assert!(
        (actual - expected).abs() <= tolerance,
        "{what}: expected {expected:.3}, got {actual:.3}"
    );
}

fn ffprobe(path: &Path, stream: &str, entry: &str) -> Vec<String> {
    let out = Command::new(find_ffprobe_path().expect("ffprobe"))
        .args(["-v", "error", "-count_frames", "-select_streams", stream, "-show_entries", entry, "-of", "default=nw=1:nk=1"])
        .arg(path)
        .output()
        .expect("run ffprobe");
    String::from_utf8_lossy(&out.stdout).lines().map(|l| l.trim().to_string()).collect()
}

/// Exact frame count and constant frame rate.
fn assert_cfr(path: &Path, frames: u64, fps: f64, label: &str) {
    let counted: u64 = ffprobe(path, "v:0", "stream=nb_read_frames")[0].parse().expect("frames");
    assert_eq!(counted, frames, "{label}: frame count");
    for entry in ["stream=avg_frame_rate", "stream=r_frame_rate"] {
        let rate = ffprobe(path, "v:0", entry)[0].clone();
        let (num, den) = rate.split_once('/').expect("rate");
        let measured = num.parse::<f64>().unwrap() / den.parse::<f64>().unwrap();
        // WebM stores millisecond timestamps, so its measured rate is approximate.
        assert!((measured - fps).abs() < 0.05, "{label}: {entry} = {rate}, want {fps}");
    }
}

fn clip(path: &Path, start: f64, duration: f64, source_in: f64, speed: f64, reverse: bool) -> StreamAudioClip {
    StreamAudioClip {
        file_path: path.to_string_lossy().to_string(),
        start,
        duration,
        source_in,
        volume: 1.0,
        speed,
        fade_in: None,
        fade_out: None,
        reverse,
        envelope_offset: 0.0,
        envelope_duration: None,
    }
}

fn recorder() -> (ProgressFn, Arc<Mutex<Vec<ExportProgress>>>) {
    let events = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&events);
    let callback: ProgressFn = Arc::new(move |e| sink.lock().unwrap().push(e));
    (callback, events)
}

fn assert_progress(events: &[ExportProgress], label: &str) {
    assert!(events.len() >= 2, "{label}: expected several progress events, got {events:?}");
    assert!(
        events.windows(2).all(|w| w[1].percent >= w[0].percent),
        "{label}: progress went backwards: {:?}",
        events.iter().map(|e| e.percent).collect::<Vec<_>>()
    );
    let last = events.last().unwrap();
    assert_eq!((last.phase.as_str(), last.percent), ("done", 100.0), "{label}");
}

#[test]
fn stream_export_is_constant_frame_rate_and_in_sync_for_every_codec_and_rate() {
    let Some(ffmpeg) = ffmpeg() else { return };
    let dir = WorkDir::new("stream");
    let audio = burst_wav(&ffmpeg, &dir);
    // (label, container, codec, width, height, fps)
    let cases = [
        ("h264_24", "mp4", "h264", 160, 90, 24.0),
        ("h264_60", "mp4", "h264", 160, 90, 60.0),
        ("h264_1080p30", "mp4", "h264", 1920, 1080, 30.0),
        ("h264_4k24", "mp4", "h264", 3840, 2160, 24.0),
        ("prores_30", "mov", "prores", 160, 90, 30.0),
        ("vp9_30", "webm", "vp9", 160, 90, 30.0),
        ("vp9_60", "webm", "vp9", 160, 90, 60.0),
    ];
    for (name, ext, codec, width, height, fps) in cases {
        let out = dir.file(&format!("{name}.{ext}"));
        let total_frames = (1.25_f64 * fps).round() as u64;
        let (callback, events) = recorder();
        let session = start_stream_export_with_progress(
            &StreamExportConfig {
                output_path: out.to_string_lossy().to_string(),
                width,
                height,
                fps,
                codec: codec.to_string(),
                video_bitrate_kbps: 2000,
                audio_bitrate_kbps: 192,
                ten_bit: false,
                vflip: false,
                hardware_accel: false,
                total_frames,
                duration_sec: total_frames as f64 / fps,
                // Burst onset at source 0.5 s, source_in 0.3, placed at 0.4 s: heard at 0.6 s.
                audio_clips: vec![clip(&audio, 0.4, 0.8, 0.3, 1.0, false)],
            },
            Some(callback),
        )
        .unwrap_or_else(|e| panic!("{name}: {e}"));
        let frame = vec![90u8; (width * height * 4) as usize];
        for _ in 0..total_frames {
            push_stream_frame(&session, &frame).expect("push");
        }
        finish_stream_export(&session).unwrap_or_else(|e| panic!("{name}: {e}"));

        assert_cfr(&out, total_frames, fps, name);
        assert_eq!(ffprobe(&out, "v:0", "stream=width,height"), [width.to_string(), height.to_string()]);
        let (onset, end) = audible_span(&ffmpeg, &out);
        assert_near(onset, 0.6, 0.03, &format!("{name} audio onset"));
        assert_near(end, 0.8, 0.03, &format!("{name} audio end"));
        let events = events.lock().unwrap();
        assert_progress(&events, name);
        assert!(events.iter().all(|e| e.job_id == session), "{name}: job id");
    }
}

#[test]
fn audio_only_mp3_and_wav_keep_timing_with_speed_and_reverse() {
    let Some(ffmpeg) = ffmpeg() else { return };
    let _jobs = jobs_lock();
    let dir = WorkDir::new("audio_only");
    let audio = burst_wav(&ffmpeg, &dir);
    // (label, clip, expected onset, expected end)
    let cases = [
        ("plain", clip(&audio, 0.25, 1.0, 0.0, 1.0, false), 0.75, 0.95),
        // 2x: source 0.5..0.7 plays at 0.25..0.35 of the clip.
        ("fast", clip(&audio, 0.5, 1.0, 0.0, 2.0, false), 0.75, 0.85),
        // Reversed window 0..1: source 0.7..0.5 plays at 0.3..0.5 of the clip.
        ("reverse", clip(&audio, 0.5, 1.0, 0.0, 1.0, true), 0.8, 1.0),
    ];
    for format in ["wav", "mp3"] {
        for (label, c, onset, end) in &cases {
            let out = dir.file(&format!("{label}.{format}"));
            export_audio_only(&out.to_string_lossy(), format, 2.0, 192, std::slice::from_ref(c))
                .unwrap_or_else(|e| panic!("{label} {format}: {e}"));
            let (a, b) = audible_span(&ffmpeg, &out);
            assert_near(a, *onset, 0.04, &format!("{label} {format} onset"));
            assert_near(b, *end, 0.04, &format!("{label} {format} end"));
            let duration: f64 = ffprobe(&out, "a:0", "stream=duration")[0].parse().expect("duration");
            assert_near(duration, 2.0, 0.06, &format!("{label} {format} duration"));
        }
    }

    let (callback, events) = recorder();
    export_audio_only_job(
        "audio-progress",
        &dir.file("progress.mp3").to_string_lossy(),
        "mp3",
        2.0,
        128,
        &[clip(&audio, 0.0, 2.0, 0.0, 1.0, false)],
        Some(callback),
    )
    .expect("mp3");
    assert_progress(&events.lock().unwrap(), "audio only");
}

/// 320x180 at 30 fps: red 0..1 s, blue 1..2 s, with the tone burst at 0.5..0.7 s.
fn red_blue_source(ffmpeg: &Path, dir: &WorkDir) -> PathBuf {
    let audio = burst_wav(ffmpeg, dir).to_string_lossy().to_string();
    let path = dir.file("source.mp4");
    run(
        ffmpeg,
        &[
            "-f", "lavfi", "-i", "color=c=red:s=320x180:r=30:d=1", "-f", "lavfi", "-i",
            "color=c=blue:s=320x180:r=30:d=1", "-i", &audio, "-filter_complex",
            "[0:v][1:v]concat=n=2:v=1:a=0[v]", "-map", "[v]", "-map", "2:a", "-c:v", "libx264",
            "-pix_fmt", "yuv420p", "-c:a", "aac",
        ],
        &path,
    );
    path
}

fn native_clip(id: &str, path: &Path, start: f64, duration: f64, speed: f64, reverse: bool) -> Value {
    json!({
        "id": id, "name": id, "asset_id": id, "track_id": "v1", "clip_type": "video",
        "timeline_range": { "start": start, "duration": duration },
        // The editor sends the timeline duration here; speed decides how much source is used.
        "source_range": { "start": 0.0, "duration": duration },
        "speed": speed, "reverse": reverse, "volume": 1.0, "linked_clip_id": null,
        "color": "#000000", "muted": false, "disabled": false,
        "file_path": path.to_string_lossy()
    })
}

fn native_timeline(clips: Vec<Value>) -> NleTimeline {
    let clips: serde_json::Map<String, Value> = clips
        .into_iter()
        .map(|c| (c["id"].as_str().unwrap().to_string(), c))
        .collect();
    serde_json::from_value(json!({
        "id": "tl", "name": "tl", "timebase_fps": 30.0,
        "tracks": [{
            "id": "v1", "name": "V1", "track_type": "video", "index": 0,
            "muted": false, "solo": false, "locked": false, "visible": true, "volume": 1.0
        }],
        "clips": clips
    }))
    .expect("timeline")
}

fn settings(out: &Path, width: u32, height: u32, fps: f64, codec: &str) -> ExportSettings {
    let format = match codec {
        "prores" => "mov",
        "vp9" => "webm",
        _ => "mp4",
    };
    serde_json::from_value(json!({
        "output_path": out.to_string_lossy(), "width": width, "height": height, "fps": fps,
        "codec": codec, "format": format, "video_bitrate_kbps": 2000, "audio_bitrate_kbps": 128
    }))
    .expect("settings")
}

fn rgb_at(ffmpeg: &Path, video: &Path, frame: u64, x: u32, y: u32) -> [u8; 3] {
    let filter = format!("select=eq(n\\,{frame}),format=rgb24,crop=1:1:{x}:{y}:exact=1");
    let out = Command::new(ffmpeg)
        .args(["-v", "error", "-i"])
        .arg(video)
        .args(["-vf", &filter, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
        .output()
        .expect("read frame");
    [out.stdout[0], out.stdout[1], out.stdout[2]]
}

fn colour_name(rgb: [u8; 3]) -> &'static str {
    match (rgb[0] > 160, rgb[1] > 140, rgb[2] > 160) {
        (true, false, false) => "red",
        (false, false, true) => "blue",
        (false, true, false) => "green",
        (true, true, false) => "yellow",
        (false, false, false) => "black",
        _ => "other",
    }
}

#[test]
fn native_export_honours_speed_and_reverse_and_reports_progress() {
    let Some(ffmpeg) = ffmpeg() else { return };
    let _jobs = jobs_lock();
    let dir = WorkDir::new("native_speed");
    let source = red_blue_source(&ffmpeg, &dir);

    // 2x: the whole 2 s source in 1 s. Red then blue, the burst at 0.25..0.35.
    let fast = dir.file("fast.mp4");
    let (callback, events) = recorder();
    render_timeline_job_with_progress(
        "native-fast",
        &native_timeline(vec![native_clip("a", &source, 0.0, 1.0, 2.0, false)]),
        &settings(&fast, 320, 180, 30.0, "h264"),
        Some(callback),
    )
    .expect("fast");
    assert_cfr(&fast, 30, 30.0, "fast");
    assert_eq!(colour_name(rgb_at(&ffmpeg, &fast, 12, 160, 90)), "red");
    assert_eq!(colour_name(rgb_at(&ffmpeg, &fast, 18, 160, 90)), "blue");
    let (onset, end) = audible_span(&ffmpeg, &fast);
    assert_near(onset, 0.25, 0.04, "2x audio onset");
    assert_near(end, 0.35, 0.04, "2x audio end");
    assert_progress(&events.lock().unwrap(), "native");

    // A clip that starts late on the timeline must delay its audio: burst at 1.5..1.7.
    let late = dir.file("late.mp4");
    render_timeline_job_with_progress(
        "native-late",
        &native_timeline(vec![native_clip("a", &source, 1.0, 1.0, 1.0, false)]),
        &settings(&late, 320, 180, 30.0, "h264"),
        None,
    )
    .expect("late");
    assert_cfr(&late, 60, 30.0, "late");
    assert_eq!(colour_name(rgb_at(&ffmpeg, &late, 29, 160, 90)), "black");
    let (onset, end) = audible_span(&ffmpeg, &late);
    assert_near(onset, 1.5, 0.03, "delayed audio onset");
    assert_near(end, 1.7, 0.03, "delayed audio end");

    // Reverse: blue first, the burst at 1.3..1.5.
    let reversed = dir.file("reversed.mp4");
    render_timeline_job_with_progress(
        "native-reverse",
        &native_timeline(vec![native_clip("a", &source, 0.0, 2.0, 1.0, true)]),
        &settings(&reversed, 320, 180, 30.0, "h264"),
        None,
    )
    .expect("reverse");
    assert_cfr(&reversed, 60, 30.0, "reverse");
    assert_eq!(colour_name(rgb_at(&ffmpeg, &reversed, 5, 160, 90)), "blue");
    assert_eq!(colour_name(rgb_at(&ffmpeg, &reversed, 55, 160, 90)), "red");
    let (onset, end) = audible_span(&ffmpeg, &reversed);
    assert_near(onset, 1.3, 0.04, "reversed audio onset");
    assert_near(end, 1.5, 0.04, "reversed audio end");
}

#[test]
fn native_export_is_cfr_and_in_sync_at_24_30_60_and_for_every_codec() {
    let Some(ffmpeg) = ffmpeg() else { return };
    let _jobs = jobs_lock();
    let dir = WorkDir::new("native_rates");
    let source = red_blue_source(&ffmpeg, &dir);
    for (codec, ext, fps) in [("h264", "mp4", 24.0), ("h264", "mp4", 60.0), ("prores", "mov", 30.0), ("vp9", "webm", 30.0)] {
        let label = format!("{codec} {fps}");
        let out = dir.file(&format!("{codec}_{}.{ext}", fps as u32));
        // A cut from the red half to the blue half at t = 1 s.
        let mut second = native_clip("b", &source, 1.0, 0.5, 1.0, false);
        second["source_range"]["start"] = json!(1.0);
        render_timeline_job_with_progress(
            &format!("native-{codec}-{fps}"),
            &native_timeline(vec![native_clip("a", &source, 0.0, 1.0, 1.0, false), second]),
            &settings(&out, 160, 90, fps, codec),
            None,
        )
        .unwrap_or_else(|e| panic!("{label}: {e}"));
        assert_cfr(&out, (1.5 * fps) as u64, fps, &label);
        let cut = fps as u64;
        assert_eq!(colour_name(rgb_at(&ffmpeg, &out, cut - 1, 80, 45)), "red", "{label}: before cut");
        assert_eq!(colour_name(rgb_at(&ffmpeg, &out, cut, 80, 45)), "blue", "{label}: on cut");
        let (onset, end) = audible_span(&ffmpeg, &out);
        assert_near(onset, 0.5, 0.03, &format!("{label} onset"));
        assert_near(end, 0.7, 0.03, &format!("{label} end"));
    }
}

#[test]
fn native_stage_grid_places_each_slot_at_its_pixels() {
    let Some(ffmpeg) = ffmpeg() else { return };
    let _jobs = jobs_lock();
    let dir = WorkDir::new("grid");
    let cells = [("red", "red"), ("green", "0x00c800"), ("blue", "blue"), ("yellow", "yellow")];
    let clips = cells
        .iter()
        .enumerate()
        .map(|(i, (name, colour))| {
            let path = dir.file(&format!("{name}.mp4"));
            let source = format!("color=c={colour}:s=320x180:r=30:d=1");
            run(&ffmpeg, &["-f", "lavfi", "-i", &source, "-c:v", "libx264", "-pix_fmt", "yuv420p"], &path);
            let (col, row) = ((i % 2) as f64, (i / 2) as f64);
            let mut c = native_clip(name, &path, 0.0, 1.0, 1.0, false);
            let rect = json!({ "x": col * 320.0, "y": row * 180.0, "width": 320.0, "height": 180.0 });
            // The last cell covers: its draw rect overflows and is clipped to the cell.
            let draw = if i == 3 {
                json!({ "x": 240.0, "y": 180.0, "width": 480.0, "height": 180.0 })
            } else {
                rect.clone()
            };
            c["slot_placement"] = json!({ "draw_rect": draw, "clip_rect": rect });
            c
        })
        .collect();
    let out = dir.file("grid.mp4");
    render_timeline_job_with_progress(
        "native-grid",
        &native_timeline(clips),
        &settings(&out, 640, 360, 30.0, "h264"),
        None,
    )
    .expect("grid");
    // Sample just inside the four corners of each cell so an offset of a few pixels fails.
    for (i, (name, _)) in cells.iter().enumerate() {
        let (x0, y0) = ((i as u32 % 2) * 320, (i as u32 / 2) * 180);
        for (dx, dy) in [(3, 3), (316, 3), (3, 176), (316, 176)] {
            let rgb = rgb_at(&ffmpeg, &out, 10, x0 + dx, y0 + dy);
            assert_eq!(colour_name(rgb), *name, "cell {i} at {},{}: {rgb:?}", x0 + dx, y0 + dy);
        }
    }
}

/// `positionX/Y` use the canvas compositor's unit, 1/720 of the frame's short side.
#[test]
fn native_position_uses_the_same_unit_as_the_compositor() {
    let Some(ffmpeg) = ffmpeg() else { return };
    let _jobs = jobs_lock();
    let dir = WorkDir::new("position");
    let source = dir.file("red.mp4");
    run(&ffmpeg, &["-f", "lavfi", "-i", "color=c=red:s=640x360:r=30:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p"], &source);
    for (width, height) in [(640_u32, 360_u32), (360, 640), (1920, 1080)] {
        // Half size, moved 100 units right and 50 up.
        let mut c = native_clip("a", &source, 0.0, 1.0, 1.0, false);
        c["transform"] = json!({
            "position": { "x": 100.0, "y": -50.0 }, "scale": { "x": 0.5, "y": 0.5 },
            "rotation": 0.0, "anchor": { "x": 0.5, "y": 0.5 }, "opacity": 1.0,
            "blend_mode": "normal", "mirror": { "horizontal": false, "vertical": false }
        });
        let out = dir.file(&format!("{width}x{height}.mp4"));
        render_timeline_job_with_progress(
            &format!("native-position-{width}x{height}"),
            &native_timeline(vec![c]),
            &settings(&out, width, height, 30.0, "h264"),
            None,
        )
        .expect("export");
        let unit = f64::from(width.min(height)) / 720.0;
        // 16:9 source contained in half the frame.
        let w = (f64::from(width) * 0.5).min(f64::from(height) * 0.5 * 16.0 / 9.0);
        let h = w * 9.0 / 16.0;
        let left = ((f64::from(width) - w) / 2.0 + 100.0 * unit).round() as u32;
        let top = ((f64::from(height) - h) / 2.0 - 50.0 * unit).round() as u32;
        let mid_y = top + (h / 2.0) as u32;
        let mid_x = left + (w / 2.0) as u32;
        let colour = |x, y| colour_name(rgb_at(&ffmpeg, &out, 5, x, y));
        let label = format!("{width}x{height} left {left} top {top}");
        assert_eq!(colour(left + 3, mid_y), "red", "{label}: inside left edge");
        assert_eq!(colour(left - 4, mid_y), "black", "{label}: outside left edge");
        assert_eq!(colour(mid_x, top + 3), "red", "{label}: inside top edge");
        assert_eq!(colour(mid_x, top - 4), "black", "{label}: outside top edge");
    }
}

#[test]
fn cancel_stops_a_running_native_export_and_leaves_no_file() {
    let Some(ffmpeg) = ffmpeg() else { return };
    let _jobs = jobs_lock();
    let dir = WorkDir::new("cancel");
    let source = dir.file("long.mp4");
    run(&ffmpeg, &["-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=20", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"], &source);
    let out = dir.file("cancelled.mp4");
    let cancel_on_first_event: ProgressFn = Arc::new(|_| {
        request_export_cancel();
    });
    let err = render_timeline_job_with_progress(
        "native-cancel",
        &native_timeline(vec![native_clip("a", &source, 0.0, 20.0, 1.0, false)]),
        &settings(&out, 1920, 1080, 60.0, "h264"),
        Some(cancel_on_first_event),
    )
    .expect_err("export must be cancelled");
    assert!(err.contains("cancelled"), "{err}");
    let left: Vec<_> = std::fs::read_dir(&dir.0)
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().contains("cancelled"))
        .collect();
    assert!(left.is_empty(), "partial output left behind: {left:?}");
}
