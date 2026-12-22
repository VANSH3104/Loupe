pub mod asset;
pub mod cache;
pub mod captions;
pub mod composition;
pub mod decode;
pub mod export;
pub mod filtergraph;
pub mod probe;
pub mod progress;
pub mod qc;
pub mod stream_export;
pub mod timeline;
pub mod transcode;

pub use asset::{AssetRegistry, MediaAsset};
pub use cache::{
    calculate_file_hash, get_app_data_dir, get_cache_dir, load_waveform_cache, save_waveform_cache,
};
pub use captions::{
    build_ass_subtitles, group_words_into_cues, is_filler_word, parse_whisper_json,
    transcribe_media_file, CaptionCue, TranscriptResult, TranscriptWord,
};
pub use decode::{
    extract_audio_to_mp3, extract_audio_waveform, extract_video_frame_jpeg, find_ffmpeg_path,
    generate_filmstrip_thumbnails, generate_poster_thumbnail,
};
pub use export::{
    build_temp_export_path, cancel_export_job, generate_export_job_id, get_export_job_status,
    get_ffmpeg_runtime_status, prune_finished_export_jobs, register_export_job, remove_export_job,
    render_timeline, render_timeline_job, render_timeline_job_with_progress,
    request_export_cancel, try_register_export_job,
    validate_exported_output, ExportJobState, ExportJobStatus, ExportOutputValidation,
    ExportSettings, FfmpegRuntimeStatus,
};
pub use composition::{
    compute_overlay_hash, encode_rgba_png, prepare_composition_overlays, prune_overlay_cache,
    rasterize_shape_rgba, FlattenedOverlay, FlattenedOverlayKind, PreparedOverlay,
    PreparedOverlayBatch,
};
pub use filtergraph::{
    build_composition_filtergraph, build_filtergraph, escape_ffmpeg_text, BuiltFiltergraph,
};
pub use progress::{ExportProgress, ProgressFn};
pub use probe::{probe_file, AudioStreamInfo, MediaMetadata, SubtitleStreamInfo, VideoStreamInfo};
pub use qc::*;
pub use stream_export::{
    cancel_stream_export, export_audio_only, export_audio_only_job, finish_stream_export,
    push_stream_frame, push_stream_frame_owned, start_stream_export,
    start_stream_export_with_progress, take_stream_frame_buffer, StreamAudioClip,
    StreamExportConfig,
};
pub use timeline::{NleTimeline, TimeRange, TimelineClip, Track, TrackType};
pub use transcode::{generate_proxy_media, ProxyOptions};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_asset_registry() {
        let mut registry = AssetRegistry::new();
        let asset = MediaAsset {
            id: "asset_1".to_string(),
            name: "test.mp4".to_string(),
            file_path: "/tmp/test.mp4".to_string(),
            kind: "video".to_string(),
            metadata: MediaMetadata {
                file_path: "/tmp/test.mp4".to_string(),
                format_name: "mov,mp4,m4a,3gp,3g2,mj2".to_string(),
                duration: 12.5,
                size_bytes: 1024 * 1024,
                bit_rate: Some(800_000),
                video_streams: vec![VideoStreamInfo {
                    index: 0,
                    codec: "h264".to_string(),
                    width: 1920,
                    height: 1080,
                    fps: 29.97,
                    pix_fmt: "yuv420p".to_string(),
                    bit_rate: Some(700_000),
                    duration: 12.5,
                    nb_frames: Some(375),
                    is_vfr: false,
                }],
                audio_streams: vec![AudioStreamInfo {
                    index: 1,
                    codec: "aac".to_string(),
                    sample_rate: 48000,
                    channels: 2,
                    channel_layout: Some("stereo".to_string()),
                    bit_rate: Some(128_000),
                    duration: 12.5,
                }],
                subtitle_streams: vec![],
                has_video: true,
                has_audio: true,
                is_vfr: false,
                primary_video: None,
                primary_audio: None,
            },
            created_at: 1000,
            offline: true,
            thumbnail_path: None,
            proxy_path: None,
        };

        registry.register(asset);
        assert!(registry.get("asset_1").is_some());
        assert_eq!(registry.list().len(), 1);
    }

    #[test]
    fn test_nle_timeline_operations() {
        let mut tl = NleTimeline::new(30.0);
        assert_eq!(tl.tracks.len(), 2);

        // Add a 10s video clip on V1
        let vid_clip = TimelineClip {
            id: "v_clip_1".to_string(),
            name: "Interview.mp4".to_string(),
            asset_id: "asset_1".to_string(),
            track_id: "v1".to_string(),
            clip_type: TrackType::Video,
            timeline_range: TimeRange::new(0.0, 10.0),
            source_range: TimeRange::new(0.0, 10.0),
            speed: 1.0,
            volume: 1.0,
            linked_clip_id: Some("a_clip_1".to_string()),
            color: "#3b82f6".to_string(),
            muted: false,
            disabled: false,
            file_path: Some("/tmp/interview.mp4".to_string()),
            transform: None,
            color_grade: None,
            text_overlay: None,
            fade_in: None,
            fade_out: None,
            slot_placement: None,
            resolved_composition: None,
            stage_slots: None,
            matte_mask_path: None,
            matte_invert: false,
            reverse: false,
        };

        // Add linked 10s audio clip on A1
        let aud_clip = TimelineClip {
            id: "a_clip_1".to_string(),
            name: "Interview.mp4 (Audio)".to_string(),
            asset_id: "asset_1".to_string(),
            track_id: "a1".to_string(),
            clip_type: TrackType::Audio,
            timeline_range: TimeRange::new(0.0, 10.0),
            source_range: TimeRange::new(0.0, 10.0),
            speed: 1.0,
            volume: 1.0,
            linked_clip_id: Some("v_clip_1".to_string()),
            color: "#10b981".to_string(),
            muted: false,
            disabled: false,
            file_path: Some("/tmp/interview.mp4".to_string()),
            transform: None,
            color_grade: None,
            text_overlay: None,
            fade_in: None,
            fade_out: None,
            slot_placement: None,
            resolved_composition: None,
            stage_slots: None,
            matte_mask_path: None,
            matte_invert: false,
            reverse: false,
        };

        tl.add_clip(vid_clip);
        tl.add_clip(aud_clip);

        assert_eq!(tl.total_duration(), 10.0);

        // Test non-destructive split of linked pair at 4.0s
        let (vp1, vp2, ap1, ap2) = tl.split_linked_pair("v_clip_1", 4.0).unwrap();
        assert_eq!(vp1, "v_clip_1");
        assert!(ap1.is_some());
        assert!(ap2.is_some());

        let part1 = tl.clips.get(&vp1).unwrap();
        assert_eq!(part1.timeline_range.duration, 4.0);

        let part2 = tl.clips.get(&vp2).unwrap();
        assert_eq!(part2.timeline_range.start, 4.0);
        assert_eq!(part2.timeline_range.duration, 6.0);
        assert_eq!(part2.source_range.start, 4.0);

        // Verify source mapping
        assert_eq!(part2.source_time_at(6.0), Some(6.0));

        // Test ripple delete on part 1
        tl.ripple_delete(&vp1).unwrap();
        let updated_part2 = tl.clips.get(&vp2).unwrap();
        assert_eq!(updated_part2.timeline_range.start, 0.0);
    }

    #[test]
    fn test_waveform_cache_and_hash() {
        let dummy_path = std::path::Path::new("/tmp/ai_editor_test_file.bin");
        let hash = calculate_file_hash(dummy_path);
        assert!(!hash.is_empty());

        let test_peaks = vec![0.1f32, 0.5, 0.9, 0.3, 0.0];
        let cache_key = format!("test_{}", hash);
        assert!(save_waveform_cache(&cache_key, &test_peaks).is_ok());

        let loaded = load_waveform_cache(&cache_key);
        assert_eq!(loaded, Some(test_peaks));
    }

    #[test]
    fn test_export_settings_default() {
        let json = r#"{"output_path": "/tmp/out.mp4"}"#;
        let settings: ExportSettings = serde_json::from_str(json).unwrap();
        assert_eq!(settings.width, 1920);
        assert_eq!(settings.height, 1080);
        assert_eq!(settings.fps, 30.0);
        assert_eq!(settings.format, "mp4");
        assert_eq!(settings.codec, "h264");
    }
}
