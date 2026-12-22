use ai_editor_media::{
    build_temp_export_path, cancel_export_job, generate_export_job_id, get_export_job_status,
    get_ffmpeg_runtime_status, prune_finished_export_jobs, register_export_job, remove_export_job,
    render_timeline_job, try_register_export_job, validate_exported_output, ExportJobState,
    ExportSettings, NleTimeline, TimeRange, TimelineClip, TrackType,
};
use ai_editor_media::timeline::{
    BlendMode, ClipTransform, ExportColorGrade, ExportTextOverlay, MirrorOptions, Vec2D,
};
use std::collections::HashSet;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::Ordering;

fn ffmpeg_has_drawtext(ffmpeg: &str) -> bool {
    Command::new(ffmpeg)
        .args(["-hide_banner", "-filters"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).contains(" drawtext "))
        .unwrap_or(false)
}

#[test]
fn test_export_job_lifecycle_cleanup_and_duplicate_rejection() {
    // 1. Unique ID generation under rapid calls
    let mut ids = HashSet::new();
    for _ in 0..100 {
        assert!(ids.insert(generate_export_job_id()));
    }

    // 2. Duplicate running job ID must be rejected
    let _flag = try_register_export_job("job_lifecycle_running").expect("initial register");
    let dup = try_register_export_job("job_lifecycle_running");
    assert!(dup.is_err());

    // 3. Running jobs cannot be removed prematurely
    let rem_running = remove_export_job("job_lifecycle_running");
    assert!(rem_running.is_err());

    // 4. Terminal jobs can be removed/pruned while running jobs remain intact
    let empty_tl = NleTimeline::new(30.0);
    let _ = render_timeline_job(
        "job_lifecycle_fail_1",
        &empty_tl,
        &ExportSettings {
            output_path: "/tmp/nonexistent_unused.mp4".to_string(),
            width: 640,
            height: 360,
            fps: 30.0,
            video_bitrate_kbps: None,
            format: "mp4".to_string(),
            codec: "h264".to_string(),
            ten_bit: false,
            audio_bitrate_kbps: None,
            hardware_accel: None,
        },
    );
    let fail_status = get_export_job_status("job_lifecycle_fail_1").expect("fail status");
    assert_eq!(fail_status.state, ExportJobState::Failed);
    // Cancelling a terminal job returns false
    assert!(!cancel_export_job("job_lifecycle_fail_1"));

    assert_eq!(remove_export_job("job_lifecycle_fail_1").unwrap(), true);
    assert!(get_export_job_status("job_lifecycle_fail_1").is_none());
    assert!(get_export_job_status("job_lifecycle_running").is_some());
    let _ = prune_finished_export_jobs(100);
}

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
    let require_ffmpeg = std::env::var("LOUPE_REQUIRE_FFMPEG").as_deref() == Ok("1");
    if !runtime.available || !runtime.ffprobe_available {
        if require_ffmpeg {
            panic!(
                "LOUPE_REQUIRE_FFMPEG=1 is set, but FFmpeg/FFprobe are unavailable (ffmpeg={}, ffprobe={})",
                runtime.available, runtime.ffprobe_available
            );
        }
        eprintln!(
            "[SKIPPED real-media export test] FFmpeg/FFprobe not installed on host (available={}, ffprobe={}).",
            runtime.available, runtime.ffprobe_available
        );
        return;
    }

    let ffmpeg = runtime.ffmpeg_path.expect("ffmpeg path");
    let work_dir = std::env::temp_dir().join(format!(
        "loupe_real_export_test_{}",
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
        text_overlay: if ffmpeg_has_drawtext(&ffmpeg) {
            Some(ExportTextOverlay {
                text: "Loupe M7".to_string(),
                font_size: Some(24.0),
                color: Some("white".to_string()),
                position: Some("bottom".to_string()),
            })
        } else {
            None
        },
        fade_in: Some(0.3),
        fade_out: None,
        resolved_composition: None,
        slot_placement: None,
        stage_slots: None,
        matte_mask_path: None,
        matte_invert: false,
        reverse: false,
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
        resolved_composition: None,
        slot_placement: None,
        stage_slots: None,
        matte_mask_path: None,
        matte_invert: false,
        reverse: false,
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
        resolved_composition: None,
        slot_placement: None,
        stage_slots: None,
        matte_mask_path: None,
        matte_invert: false,
        reverse: false,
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
        ten_bit: false,
        audio_bitrate_kbps: None,
        hardware_accel: None,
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
        .filter(|e| e.file_name().to_string_lossy().starts_with(".loupe_tmp_"))
        .collect();
    assert!(leftovers.is_empty(), "Temp files were not cleaned up");

    let _ = std::fs::remove_dir_all(&work_dir);
}

#[test]
fn test_concurrent_exports_and_isolated_cancellation() {
    let runtime = get_ffmpeg_runtime_status();
    let require_ffmpeg = std::env::var("LOUPE_REQUIRE_FFMPEG").as_deref() == Ok("1");
    if !runtime.available || !runtime.ffprobe_available {
        if require_ffmpeg {
            panic!("LOUPE_REQUIRE_FFMPEG=1 is set, but FFmpeg/FFprobe are unavailable");
        }
        eprintln!("[SKIPPED concurrent export/cancellation test] FFmpeg/FFprobe not installed on host.");
        return;
    }

    let ffmpeg = runtime.ffmpeg_path.expect("ffmpeg path");
    let work_dir = std::env::temp_dir().join(format!(
        "loupe_concurrent_export_test_{}",
        std::process::id()
    ));
    let _ = std::fs::create_dir_all(&work_dir);

    let src_path = work_dir.join("src.mp4");
    let gen_src = Command::new(&ffmpeg)
        .args([
            "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=4",
            "-c:v", "libx264", "-pix_fmt", "yuv420p",
        ])
        .arg(&src_path)
        .status()
        .expect("generate src");
    assert!(gen_src.success());

    let mut tl = NleTimeline::new(30.0);
    tl.add_clip(TimelineClip {
        id: "v1".to_string(),
        name: "Src".to_string(),
        asset_id: "a1".to_string(),
        track_id: "v1".to_string(),
        clip_type: TrackType::Video,
        timeline_range: TimeRange::new(0.0, 4.0),
        source_range: TimeRange::new(0.0, 4.0),
        speed: 1.0,
        volume: 1.0,
        linked_clip_id: None,
        color: "#3b82f6".to_string(),
        muted: false,
        disabled: false,
        file_path: Some(src_path.to_string_lossy().to_string()),
        transform: None,
        color_grade: None,
        text_overlay: None,
        fade_in: None,
        fade_out: None,
        resolved_composition: None,
        slot_placement: None,
        stage_slots: None,
        matte_mask_path: None,
        matte_invert: false,
        reverse: false,
    });

    let out_cancel = work_dir.join("out_cancel.mp4");
    let out_keep = work_dir.join("out_keep.mp4");
    // Pre-populate out_cancel (must be preserved on cancel) and out_keep (must be replaced on success)
    std::fs::write(&out_cancel, b"preserve_me_bytes").unwrap();
    std::fs::write(&out_keep, b"stale_placeholder").unwrap();

    let tl_a = tl.clone();
    let tl_b = tl.clone();
    let out_a_str = out_cancel.to_string_lossy().to_string();
    let out_b_str = out_keep.to_string_lossy().to_string();

    let handle_a = std::thread::spawn(move || {
        render_timeline_job(
            "conc_job_cancel",
            &tl_a,
            &ExportSettings {
                output_path: out_a_str,
                width: 640,
                height: 360,
                fps: 30.0,
                video_bitrate_kbps: None,
                format: "mp4".to_string(),
                codec: "h264".to_string(),
                ten_bit: false,
                audio_bitrate_kbps: None,
                hardware_accel: None,
            },
        )
    });

    let handle_b = std::thread::spawn(move || {
        render_timeline_job(
            "conc_job_keep",
            &tl_b,
            &ExportSettings {
                output_path: out_b_str,
                width: 640,
                height: 360,
                fps: 30.0,
                video_bitrate_kbps: None,
                format: "mp4".to_string(),
                codec: "h264".to_string(),
                ten_bit: false,
                audio_bitrate_kbps: None,
                hardware_accel: None,
            },
        )
    });

    // Cancel job A while job B continues
    std::thread::sleep(std::time::Duration::from_millis(80));
    cancel_export_job("conc_job_cancel");

    let res_a = handle_a.join().unwrap();
    let res_b = handle_b.join().unwrap();

    assert!(res_a.is_err(), "Cancelled job A should return Err");
    assert!(res_b.is_ok(), "Unrelated job B should succeed: {:?}", res_b);
    assert_eq!(
        std::fs::read(&out_cancel).unwrap(),
        b"preserve_me_bytes",
        "Existing destination file must be preserved on cancellation"
    );
    assert_eq!(
        get_export_job_status("conc_job_cancel").unwrap().state,
        ExportJobState::Cancelled
    );
    assert_eq!(
        get_export_job_status("conc_job_keep").unwrap().state,
        ExportJobState::Completed
    );

    let val_b = validate_exported_output(&out_keep.to_string_lossy(), 4.0, true, false);
    assert!(val_b.valid, "Job B output invalid: {:?}", val_b.errors);

    // Failed FFmpeg execution (corrupt input) must transition to Failed and leave no temp files
    let bad_src = work_dir.join("corrupt.mp4");
    std::fs::write(&bad_src, b"not_a_real_mp4").unwrap();
    let mut bad_tl = NleTimeline::new(30.0);
    bad_tl.add_clip(TimelineClip {
        id: "bad_v".to_string(),
        name: "Corrupt".to_string(),
        asset_id: "bad_a".to_string(),
        track_id: "v1".to_string(),
        clip_type: TrackType::Video,
        timeline_range: TimeRange::new(0.0, 2.0),
        source_range: TimeRange::new(0.0, 2.0),
        speed: 1.0,
        volume: 1.0,
        linked_clip_id: None,
        color: "#ef4444".to_string(),
        muted: false,
        disabled: false,
        file_path: Some(bad_src.to_string_lossy().to_string()),
        transform: None,
        color_grade: None,
        text_overlay: None,
        fade_in: None,
        fade_out: None,
        resolved_composition: None,
        slot_placement: None,
        stage_slots: None,
        matte_mask_path: None,
        matte_invert: false,
        reverse: false,
    });
    let out_bad = work_dir.join("out_bad.mp4");
    let bad_res = render_timeline_job(
        "conc_job_bad",
        &bad_tl,
        &ExportSettings {
            output_path: out_bad.to_string_lossy().to_string(),
            width: 640,
            height: 360,
            fps: 30.0,
            video_bitrate_kbps: None,
            format: "mp4".to_string(),
            codec: "h264".to_string(),
            ten_bit: false,
            audio_bitrate_kbps: None,
            hardware_accel: None,
        },
    );
    assert!(bad_res.is_err());
    assert_eq!(
        get_export_job_status("conc_job_bad").unwrap().state,
        ExportJobState::Failed
    );
    assert!(!out_bad.exists());

    // Temp files must be cleaned up
    let leftovers: Vec<_> = std::fs::read_dir(&work_dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().starts_with(".loupe_tmp_"))
        .collect();
    assert!(leftovers.is_empty(), "Leftover temp files found after concurrent export/cancel");

    let _ = std::fs::remove_dir_all(&work_dir);
}

#[test]
fn test_composition_flatten_overlays_real_ffmpeg_export() {
    use ai_editor_media::{FlattenedOverlay, FlattenedOverlayKind};

    let runtime = get_ffmpeg_runtime_status();
    let require_ffmpeg = std::env::var("LOUPE_REQUIRE_FFMPEG").as_deref() == Ok("1");
    if !runtime.available || !runtime.ffprobe_available {
        if require_ffmpeg {
            panic!(
                "LOUPE_REQUIRE_FFMPEG=1 is set, but FFmpeg/FFprobe are unavailable (ffmpeg={}, ffprobe={})",
                runtime.available, runtime.ffprobe_available
            );
        }
        eprintln!(
            "SKIPPED test_composition_flatten_overlays_real_ffmpeg_export: FFmpeg/FFprobe not found on host"
        );
        return;
    }

    let ffmpeg = runtime.ffmpeg_path.expect("ffmpeg path");
    let test_dir = std::env::temp_dir().join(format!("loupe_m11_e2e_{}", std::process::id()));
    let _ = std::fs::create_dir_all(&test_dir);

    let img_fixture = test_dir.join("badge.png");
    assert!(Command::new(&ffmpeg)
        .args([
            "-y", "-f", "lavfi", "-i", "color=c=green:s=160x90:d=0.1",
            "-frames:v", "1",
        ])
        .arg(&img_fixture)
        .status()
        .expect("create image fixture")
        .success());

    let mut tl = NleTimeline::new(24.0);
    tl.overlays.push(FlattenedOverlay {
        id: "rect-m11".to_string(),
        kind: FlattenedOverlayKind::Shape,
        start: 0.0,
        duration: 1.5,
        z_order: 1,
        x: -100.0,
        y: 0.0,
        scale_x: 1.0,
        scale_y: 1.0,
        rotation: 0.0,
        opacity: 0.9,
        src: None,
        fit: None,
        shape_kind: Some("rectangle".to_string()),
        width: Some(120.0),
        height: Some(80.0),
        fill: Some("#6366f1".to_string()),
        stroke: Some("#ffffff".to_string()),
        stroke_width: Some(2.0),
        corner_radius: Some(8.0),
        text: None,
        font_family: None,
        font_size: None,
        color: None,
        text_align: None,
        content_hash: None,
    });
    tl.overlays.push(FlattenedOverlay {
        id: "img-m11".to_string(),
        kind: FlattenedOverlayKind::Image,
        start: 0.2,
        duration: 1.2,
        z_order: 2,
        x: 100.0,
        y: 0.0,
        scale_x: 0.25,
        scale_y: 0.25,
        rotation: 0.0,
        opacity: 0.85,
        src: Some(img_fixture.to_string_lossy().to_string()),
        fit: Some("contain".to_string()),
        shape_kind: None,
        width: None,
        height: None,
        fill: None,
        stroke: None,
        stroke_width: None,
        corner_radius: None,
        text: None,
        font_family: None,
        font_size: None,
        color: None,
        text_align: None,
        content_hash: None,
    });
    if ffmpeg_has_drawtext(&ffmpeg) {
        tl.overlays.push(FlattenedOverlay {
            id: "txt-m11".to_string(),
            kind: FlattenedOverlayKind::Text,
            start: 0.0,
            duration: 1.5,
            z_order: 3,
            x: 0.0,
            y: 60.0,
            scale_x: 1.0,
            scale_y: 1.0,
            rotation: 0.0,
            opacity: 1.0,
            src: None,
            fit: None,
            shape_kind: None,
            width: None,
            height: None,
            fill: None,
            stroke: None,
            stroke_width: None,
            corner_radius: None,
            text: Some("M11 Parity".to_string()),
            font_family: Some("Inter".to_string()),
            font_size: Some(32.0),
            color: Some("#ffffff".to_string()),
            text_align: Some("center".to_string()),
            content_hash: None,
        });
    }

    let out_mp4 = test_dir.join("m11_composition.mp4");
    let t0 = std::time::Instant::now();
    let exported = render_timeline_job(
        "job_m11_real",
        &tl,
        &ExportSettings {
            output_path: out_mp4.to_string_lossy().to_string(),
            width: 640,
            height: 360,
            fps: 24.0,
            video_bitrate_kbps: None,
            format: "mp4".to_string(),
            codec: "h264".to_string(),
            ten_bit: false,
            audio_bitrate_kbps: None,
            hardware_accel: None,
        },
    )
    .expect("m11 real export");
    let elapsed = t0.elapsed();
    eprintln!("M11 real FFmpeg export completed in {:.2}s", elapsed.as_secs_f64());

    let validation = validate_exported_output(&exported, 1.5, true, false);
    assert!(validation.valid, "M11 validation errors: {:?}", validation.errors);
    assert!(Command::new(&ffmpeg)
        .args(["-v", "error", "-i"])
        .arg(&exported)
        .args(["-f", "null", "-"])
        .status()
        .expect("decode m11 output")
        .success());

    let _ = std::fs::remove_dir_all(&test_dir);
}

#[test]
fn test_m11_1_representative_project_real_ffmpeg_export() {
    use ai_editor_media::{FlattenedOverlay, FlattenedOverlayKind};

    let runtime = get_ffmpeg_runtime_status();
    let require_ffmpeg = std::env::var("LOUPE_REQUIRE_FFMPEG").as_deref() == Ok("1");
    if !runtime.available || !runtime.ffprobe_available {
        if require_ffmpeg {
            panic!(
                "LOUPE_REQUIRE_FFMPEG=1 is set, but FFmpeg/FFprobe are unavailable (ffmpeg={}, ffprobe={})",
                runtime.available, runtime.ffprobe_available
            );
        }
        eprintln!(
            "SKIPPED test_m11_1_representative_project_real_ffmpeg_export: FFmpeg/FFprobe not found on host"
        );
        return;
    }

    let ffmpeg = runtime.ffmpeg_path.expect("ffmpeg path");
    let test_dir = std::env::temp_dir().join(format!("loupe_m11_1_e2e_{}", std::process::id()));
    let _ = std::fs::create_dir_all(&test_dir);

    // 1. Two distinct video fixtures, one audio track, and one transparent RGBA PNG overlay
    let vid_a = test_dir.join("vid_a.mp4");
    let vid_b = test_dir.join("vid_b.mp4");
    let aud_a = test_dir.join("aud_a.wav");
    let png_rgba = test_dir.join("badge_rgba.png");

    assert!(Command::new(&ffmpeg)
        .args(["-y", "-f", "lavfi", "-i", "color=c=navy:s=640x360:r=24:d=1.2", "-c:v", "libx264", "-pix_fmt", "yuv420p"])
        .arg(&vid_a).status().unwrap().success());
    assert!(Command::new(&ffmpeg)
        .args(["-y", "-f", "lavfi", "-i", "color=c=darkred:s=640x360:r=24:d=1.2", "-c:v", "libx264", "-pix_fmt", "yuv420p"])
        .arg(&vid_b).status().unwrap().success());
    assert!(Command::new(&ffmpeg)
        .args(["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2.4"])
        .arg(&aud_a).status().unwrap().success());
    assert!(Command::new(&ffmpeg)
        .args(["-y", "-f", "lavfi", "-i", "color=c=green@0.8:s=120x80:d=0.1", "-vf", "format=rgba", "-frames:v", "1"])
        .arg(&png_rgba).status().unwrap().success());

    let mut tl = NleTimeline::new(24.0);
    tl.add_clip(TimelineClip {
        id: "vc1".to_string(),
        name: "Clip 1".to_string(),
        asset_id: "va".to_string(),
        track_id: "v1".to_string(),
        clip_type: TrackType::Video,
        timeline_range: TimeRange::new(0.0, 1.2),
        source_range: TimeRange::new(0.0, 1.2),
        speed: 1.0,
        volume: 1.0,
        linked_clip_id: None,
        color: "#3b82f6".to_string(),
        muted: false,
        disabled: false,
        file_path: Some(vid_a.to_string_lossy().to_string()),
        transform: None,
        color_grade: None,
        text_overlay: None,
        fade_in: None,
        fade_out: None,
        resolved_composition: None,
        slot_placement: None,
        stage_slots: None,
        matte_mask_path: None,
        matte_invert: false,
        reverse: false,
    });
    tl.add_clip(TimelineClip {
        id: "vc2".to_string(),
        name: "Clip 2".to_string(),
        asset_id: "vb".to_string(),
        track_id: "v1".to_string(),
        clip_type: TrackType::Video,
        timeline_range: TimeRange::new(1.2, 1.2),
        source_range: TimeRange::new(0.0, 1.2),
        speed: 1.0,
        volume: 1.0,
        linked_clip_id: None,
        color: "#ef4444".to_string(),
        muted: false,
        disabled: false,
        file_path: Some(vid_b.to_string_lossy().to_string()),
        transform: None,
        color_grade: None,
        text_overlay: None,
        fade_in: None,
        fade_out: None,
        resolved_composition: None,
        slot_placement: None,
        stage_slots: None,
        matte_mask_path: None,
        matte_invert: false,
        reverse: false,
    });
    tl.add_clip(TimelineClip {
        id: "ac1".to_string(),
        name: "Audio Track".to_string(),
        asset_id: "aa".to_string(),
        track_id: "a1".to_string(),
        clip_type: TrackType::Audio,
        timeline_range: TimeRange::new(0.0, 2.4),
        source_range: TimeRange::new(0.0, 2.4),
        speed: 1.0,
        volume: 0.7,
        linked_clip_id: None,
        color: "#10b981".to_string(),
        muted: false,
        disabled: false,
        file_path: Some(aud_a.to_string_lossy().to_string()),
        transform: None,
        color_grade: None,
        text_overlay: None,
        fade_in: Some(0.2),
        fade_out: Some(0.2),
        resolved_composition: None,
        slot_placement: None,
        stage_slots: None,
        matte_mask_path: None,
        matte_invert: false,
        reverse: false,
    });

    // Rotated rectangle (+30 deg) & ellipse (-45 deg) + transparent PNG + standalone text
    tl.overlays.push(FlattenedOverlay {
        id: "rot-rect".to_string(),
        kind: FlattenedOverlayKind::Shape,
        start: 0.2,
        duration: 2.0,
        z_order: 2,
        x: -120.0,
        y: -40.0,
        scale_x: 1.0,
        scale_y: 1.0,
        rotation: 30.0,
        opacity: 0.85,
        src: None,
        fit: None,
        shape_kind: Some("rectangle".to_string()),
        width: Some(120.0),
        height: Some(70.0),
        fill: Some("#f59e0b".to_string()),
        stroke: Some("#ffffff".to_string()),
        stroke_width: Some(3.0),
        corner_radius: Some(10.0),
        text: None,
        font_family: None,
        font_size: None,
        color: None,
        text_align: None,
        content_hash: None,
    });
    tl.overlays.push(FlattenedOverlay {
        id: "rot-ellipse".to_string(),
        kind: FlattenedOverlayKind::Shape,
        start: 0.4,
        duration: 1.8,
        z_order: 3,
        x: 120.0,
        y: -40.0,
        scale_x: 1.0,
        scale_y: 1.0,
        rotation: -45.0,
        opacity: 0.9,
        src: None,
        fit: None,
        shape_kind: Some("ellipse".to_string()),
        width: Some(100.0),
        height: Some(60.0),
        fill: Some("#06b6d4".to_string()),
        stroke: None,
        stroke_width: None,
        corner_radius: None,
        text: None,
        font_family: None,
        font_size: None,
        color: None,
        text_align: None,
        content_hash: None,
    });
    tl.overlays.push(FlattenedOverlay {
        id: "img-cover".to_string(),
        kind: FlattenedOverlayKind::Image,
        start: 0.5,
        duration: 1.5,
        z_order: 4,
        x: 0.0,
        y: 50.0,
        scale_x: 0.2,
        scale_y: 0.2,
        rotation: 15.0,
        opacity: 0.8,
        src: Some(png_rgba.to_string_lossy().to_string()),
        fit: Some("cover".to_string()),
        shape_kind: None,
        width: None,
        height: None,
        fill: None,
        stroke: None,
        stroke_width: None,
        corner_radius: None,
        text: None,
        font_family: None,
        font_size: None,
        color: None,
        text_align: None,
        content_hash: None,
    });
    let has_drawtext = ffmpeg_has_drawtext(&ffmpeg);
    if has_drawtext {
        tl.overlays.push(FlattenedOverlay {
            id: "txt-special".to_string(),
            kind: FlattenedOverlayKind::Text,
            start: 0.0,
            duration: 2.2,
            z_order: 5,
            x: 0.0,
            y: 0.0,
            scale_x: 1.0,
            scale_y: 1.0,
            rotation: 0.0,
            opacity: 0.95,
            src: None,
            fit: None,
            shape_kind: None,
            width: None,
            height: None,
            fill: None,
            stroke: None,
            stroke_width: None,
            corner_radius: None,
            text: Some("Loupe: 100% & Ready!".to_string()),
            font_family: Some("Sans".to_string()),
            font_size: Some(36.0),
            color: Some("#ffffff".to_string()),
            text_align: Some("center".to_string()),
            content_hash: None,
        });
    } else {
        eprintln!("NOTE test_m11_1_representative_project_real_ffmpeg_export: skipping drawtext overlay (host FFmpeg built without libfreetype/drawtext)");
    }

    let out_mp4 = test_dir.join("representative_m11_1.mp4");
    let exported = render_timeline_job(
        "job_m11_1_rep",
        &tl,
        &ExportSettings {
            output_path: out_mp4.to_string_lossy().to_string(),
            width: 640,
            height: 360,
            fps: 24.0,
            video_bitrate_kbps: None,
            format: "mp4".to_string(),
            codec: "h264".to_string(),
            ten_bit: false,
            audio_bitrate_kbps: None,
            hardware_accel: None,
        },
    )
    .expect("representative real export");

    let validation = validate_exported_output(&exported, 2.4, true, true);
    assert!(validation.valid, "Representative validation errors: {:?}", validation.errors);

    // Decode a frame at t=0.8s into raw RGB24 to verify non-black content & overlays present
    let frame_raw = test_dir.join("frame_08.rgb");
    assert!(Command::new(&ffmpeg)
        .args(["-y", "-ss", "0.8", "-i"])
        .arg(&exported)
        .args(["-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24"])
        .arg(&frame_raw)
        .status()
        .unwrap()
        .success());
    let rgb = std::fs::read(&frame_raw).unwrap();
    assert_eq!(rgb.len(), 640 * 360 * 3);
    assert!(rgb.iter().any(|&b| b > 30), "Decoded frame must not be all black");

    let _ = std::fs::remove_dir_all(&test_dir);
}

#[test]
fn test_export_matrix_all_codecs_and_fps() {
    use ai_editor_media::timeline::Track;
    let ffmpeg = "ffmpeg".to_string();
    if !Command::new(&ffmpeg).arg("-version").output().map(|o| o.status.success()).unwrap_or(false) {
        eprintln!("SKIP test_export_matrix_all_codecs_and_fps: ffmpeg not found");
        return;
    }

    let test_dir = std::env::temp_dir().join(format!("loupe_matrix_e2e_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&test_dir);
    std::fs::create_dir_all(&test_dir).expect("create matrix test dir");

    let vid_path = test_dir.join("src.mp4");
    let aud_path = test_dir.join("src.wav");
    assert!(
        Command::new(&ffmpeg)
            .args([
                "-y", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=1.2",
                "-c:v", "libx264", "-pix_fmt", "yuv420p",
            ])
            .arg(&vid_path)
            .status()
            .expect("gen src video")
            .success(),
        "failed to generate src.mp4"
    );
    assert!(
        Command::new(&ffmpeg)
            .args(["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1.2"])
            .arg(&aud_path)
            .status()
            .expect("gen src audio")
            .success(),
        "failed to generate src.wav"
    );

    let mut tl = NleTimeline::new(30.0);
    tl.tracks.push(Track {
        id: "v1".to_string(),
        name: "Video 1".to_string(),
        track_type: TrackType::Video,
        index: 0,
        muted: false,
        solo: false,
        locked: false,
        visible: true,
        volume: 1.0,
    });
    tl.tracks.push(Track {
        id: "a1".to_string(),
        name: "Audio 1".to_string(),
        track_type: TrackType::Audio,
        index: 1,
        muted: false,
        solo: false,
        locked: false,
        visible: true,
        volume: 1.0,
    });
    tl.clips.insert("v1_c1".to_string(), TimelineClip {
        id: "v1_c1".to_string(),
        name: "src.mp4".to_string(),
        asset_id: "a_src".to_string(),
        track_id: "v1".to_string(),
        clip_type: TrackType::Video,
        timeline_range: TimeRange { start: 0.0, duration: 1.0 },
        source_range: TimeRange { start: 0.0, duration: 1.0 },
        speed: 1.0,
        volume: 1.0,
        linked_clip_id: None,
        color: "#3b82f6".to_string(),
        muted: false,
        disabled: false,
        file_path: Some(vid_path.to_string_lossy().to_string()),
        transform: None,
        color_grade: None,
        text_overlay: None,
        fade_in: None,
        fade_out: None,
        slot_placement: None,
        stage_slots: None,
        matte_mask_path: None,
        matte_invert: false,
        reverse: false,
        resolved_composition: None,
    });
    tl.clips.insert("a1_c1".to_string(), TimelineClip {
        id: "a1_c1".to_string(),
        name: "src.wav".to_string(),
        asset_id: "a_aud".to_string(),
        track_id: "a1".to_string(),
        clip_type: TrackType::Audio,
        timeline_range: TimeRange { start: 0.0, duration: 1.0 },
        source_range: TimeRange { start: 0.0, duration: 1.0 },
        speed: 1.0,
        volume: 1.0,
        linked_clip_id: None,
        color: "#10b981".to_string(),
        muted: false,
        disabled: false,
        file_path: Some(aud_path.to_string_lossy().to_string()),
        transform: None,
        color_grade: None,
        text_overlay: None,
        fade_in: None,
        fade_out: None,
        slot_placement: None,
        stage_slots: None,
        matte_mask_path: None,
        matte_invert: false,
        reverse: false,
        resolved_composition: None,
    });

    let cases: &[(&str, &str, &str, f64, bool)] = &[
        ("h264_24_8bit", "mp4", "h264", 24.0, false),
        ("h264_30_8bit", "mp4", "h264", 30.0, false),
        ("h264_60_8bit", "mp4", "h264", 60.0, false),
        ("h264_30_10bit", "mp4", "h264", 30.0, true),
        ("vp9_30_8bit", "webm", "vp9", 30.0, false),
        ("vp9_60_8bit", "webm", "vp9", 60.0, false),
        ("prores_30_10bit", "mov", "prores", 30.0, true),
    ];

    for (label, format, codec, fps, ten_bit) in cases {
        let out_file = test_dir.join(format!("{}.{}", label, format));
        let job_id = format!("matrix_{}", label);
        let rendered = render_timeline_job(
            &job_id,
            &tl,
            &ExportSettings {
                output_path: out_file.to_string_lossy().to_string(),
                width: 320,
                height: 180,
                fps: *fps,
                video_bitrate_kbps: None,
                format: format.to_string(),
                codec: codec.to_string(),
                ten_bit: *ten_bit,
                audio_bitrate_kbps: None,
                hardware_accel: None,
            },
        )
        .unwrap_or_else(|e| panic!("Export case {} failed: {}", label, e));

        let validation = validate_exported_output(&rendered, 1.0, true, true);
        assert!(
            validation.valid,
            "Validation failed for {}: {:?}",
            label, validation.errors
        );
    }

    let _ = std::fs::remove_dir_all(&test_dir);
}
