use ai_editor_media::{
    build_temp_export_path, cancel_export_job, get_export_job_status, get_ffmpeg_runtime_status,
    register_export_job, render_timeline_job, validate_exported_output, ExportJobState,
    ExportSettings, NleTimeline, TimeRange, TimelineClip, TrackType,
};
use ai_editor_media::timeline::{
    BlendMode, ClipTransform, ExportColorGrade, ExportTextOverlay, MirrorOptions, Vec2D,
};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::Ordering;

#[test]
fn test_export_job_isolation_and_unique_temp_paths() {
    let flag_a = register_export_job("job_iso_a");
    let flag_b = register_export_job("job_iso_b");

    // Cancelling job A must NOT cancel job B
    assert!(cancel_export_job("job_iso_a"));
    assert!(flag_a.load(Ordering::SeqCst));
    assert!(!flag_b.load(Ordering::SeqCst));

    let status_a = get_export_job_status("job_iso_a").expect("job_iso_a status");
    assert_eq!(status_a.state, ExportJobState::Running);

    let out = PathBuf::from("/tmp/shared_output.mp4");
    let tmp_a = build_temp_export_path(&out, "job_iso_a");
    let tmp_b = build_temp_export_path(&out, "job_iso_b");
    assert_ne!(tmp_a, tmp_b);
    assert!(tmp_a.to_string_lossy().contains("job_iso_a"));
    assert!(tmp_b.to_string_lossy().contains("job_iso_b"));
}

#[test]
fn test_real_media_export_and_ffprobe_validation() {
    let runtime = get_ffmpeg_runtime_status();
    if !runtime.available || !runtime.ffprobe_available {
        eprintln!(
            "[SKIPPED real-media export test] FFmpeg/FFprobe not installed on host (available={}, ffprobe={}). Run in CI with FFmpeg provisioned.",
            runtime.available, runtime.ffprobe_available
        );
        return;
    }

    let ffmpeg = runtime.ffmpeg_path.expect("ffmpeg path");
    let work_dir = std::env::temp_dir().join(format!(
        "filmcraft_real_export_test_{}",
        std::process::id()
    ));
    let _ = std::fs::create_dir_all(&work_dir);

    let v1_path = work_dir.join("clip1.mp4");
    let v2_path = work_dir.join("clip2.mp4");
    let a1_path = work_dir.join("audio1.wav");
    let out_path = work_dir.join("final_export.mp4");

    // 1. Synthesize reproducible media fixtures using FFmpeg
    let gen_v1 = Command::new(&ffmpeg)
        .args([
            "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=2",
            "-c:v", "libx264", "-pix_fmt", "yuv420p",
        ])
        .arg(&v1_path)
        .status()
        .expect("generate v1");
    assert!(gen_v1.success(), "Failed to generate clip1.mp4");

    let gen_v2 = Command::new(&ffmpeg)
        .args([
            "-y", "-f", "lavfi", "-i", "smptebars=size=640x360:rate=30:duration=3",
            "-c:v", "libx264", "-pix_fmt", "yuv420p",
        ])
        .arg(&v2_path)
        .status()
        .expect("generate v2");
    assert!(gen_v2.success(), "Failed to generate clip2.mp4");

    let gen_a1 = Command::new(&ffmpeg)
        .args(["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=4"])
        .arg(&a1_path)
        .status()
        .expect("generate a1");
    assert!(gen_a1.success(), "Failed to generate audio1.wav");

    // 2. Build NleTimeline with 2 video clips, 1 audio clip, transform, color, text, fade
    let mut tl = NleTimeline::new(30.0);
    tl.add_clip(TimelineClip {
        id: "v1".to_string(),
        name: "Clip 1".to_string(),
        asset_id: "a_v1".to_string(),
        track_id: "v1".to_string(),
        clip_type: TrackType::Video,
        timeline_range: TimeRange::new(0.0, 2.0),
        source_range: TimeRange::new(0.0, 2.0),
        speed: 1.0,
        volume: 1.0,
        linked_clip_id: None,
        color: "#3b82f6".to_string(),
        muted: false,
        disabled: false,
        file_path: Some(v1_path.to_string_lossy().to_string()),
        transform: Some(ClipTransform {
            position: Vec2D::new(0.0, 0.0),
            scale: Vec2D::new(0.9, 0.9),
            rotation: 0.0,
            anchor: Vec2D::new(0.5, 0.5),
            opacity: 1.0,
            blend_mode: BlendMode::Normal,
            mirror: MirrorOptions { horizontal: true, vertical: false },
            crop: None,
            keyframes: None,
        }),
        color_grade: Some(ExportColorGrade {
            enabled: Some(true),
            exposure: Some(0.2),
            contrast: Some(15.0),
            saturation: Some(10.0),
            temperature: Some(10.0),
            tint: None,
            lut_name: None,
        }),
        text_overlay: Some(ExportTextOverlay {
            text: "Filmcraft M7".to_string(),
            font_size: Some(24.0),
            color: Some("white".to_string()),
            position: Some("bottom".to_string()),
        }),
        fade_in: Some(0.3),
        fade_out: None,
    });

    tl.add_clip(TimelineClip {
        id: "v2".to_string(),
        name: "Clip 2".to_string(),
        asset_id: "a_v2".to_string(),
        track_id: "v1".to_string(),
        clip_type: TrackType::Video,
        timeline_range: TimeRange::new(2.0, 2.0),
        source_range: TimeRange::new(0.5, 2.0),
        speed: 1.0,
        volume: 1.0,
        linked_clip_id: None,
        color: "#8b5cf6".to_string(),
        muted: false,
        disabled: false,
        file_path: Some(v2_path.to_string_lossy().to_string()),
        transform: None,
        color_grade: None,
        text_overlay: None,
        fade_in: None,
        fade_out: Some(0.3),
    });

    tl.add_clip(TimelineClip {
        id: "a1".to_string(),
        name: "Audio 1".to_string(),
        asset_id: "a_a1".to_string(),
        track_id: "a1".to_string(),
        clip_type: TrackType::Audio,
        timeline_range: TimeRange::new(0.0, 4.0),
        source_range: TimeRange::new(0.0, 4.0),
        speed: 1.0,
        volume: 0.8,
        linked_clip_id: None,
        color: "#10b981".to_string(),
        muted: false,
        disabled: false,
        file_path: Some(a1_path.to_string_lossy().to_string()),
        transform: None,
        color_grade: None,
        text_overlay: None,
        fade_in: Some(0.2),
        fade_out: Some(0.2),
    });

    // 3. Execute real export job
    let settings = ExportSettings {
        output_path: out_path.to_string_lossy().to_string(),
        width: 640,
        height: 360,
        fps: 30.0,
        video_bitrate_kbps: None,
        format: "mp4".to_string(),
        codec: "h264".to_string(),
    };

    let exported = render_timeline_job("real_job_1", &tl, &settings)
        .expect("Real FFmpeg export should succeed");
    assert_eq!(exported, out_path.to_string_lossy().to_string());

    // 4. Verify via FFprobe + full decode check
    let validation = validate_exported_output(&exported, 4.0, true, true);
    assert!(validation.valid, "Validation errors: {:?}", validation.errors);
    assert!(validation.has_video);
    assert!(validation.has_audio);
    assert!(validation.file_size_bytes > 1000);

    let decode_ok = Command::new(&ffmpeg)
        .args(["-v", "error", "-i"])
        .arg(&out_path)
        .args(["-f", "null", "-"])
        .status()
        .expect("decode check");
    assert!(decode_ok.success(), "Exported MP4 failed full decode check");

    // Verify no temp files left behind
    let leftovers: Vec<_> = std::fs::read_dir(&work_dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().starts_with(".filmcraft_tmp_"))
        .collect();
    assert!(leftovers.is_empty(), "Temp files were not cleaned up");

    let _ = std::fs::remove_dir_all(&work_dir);
}
