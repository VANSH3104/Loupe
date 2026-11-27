use crate::export::ExportSettings;
use crate::timeline::TimelineClip;

#[derive(Debug, Clone)]
pub struct BuiltFiltergraph {
    pub filter_complex: String,
    pub video_map: String,
    pub audio_map: Option<String>,
    pub supported_operations: Vec<String>,
    pub warnings: Vec<String>,
    pub total_duration: f64,
}

/// Escapes text safely for FFmpeg drawtext filter arguments.
pub fn escape_ffmpeg_text(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 8);
    for ch in input.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '\'' => out.push_str("\\'"),
            ':' => out.push_str("\\:"),
            '%' => out.push_str("\\%"),
            '\n' => out.push(' '),
            '\r' => {}
            _ => out.push(ch),
        }
    }
    out
}

fn validate_finite_positive(val: f64, label: &str) -> Result<f64, String> {
    if !val.is_finite() || val <= 0.0 {
        return Err(format!("Invalid {}: must be finite and > 0 (got {})", label, val));
    }
    Ok(val)
}

/// Builds a validated, modular FFmpeg filter_complex graph from video/audio clips.
pub fn build_filtergraph(
    video_clips: &[TimelineClip],
    audio_clips: &[TimelineClip],
    settings: &ExportSettings,
    total_duration: f64,
) -> Result<BuiltFiltergraph, String> {
    if video_clips.is_empty() && audio_clips.is_empty() {
        return Err("Cannot build filtergraph: no active video or audio clips".to_string());
    }
    if settings.width == 0 || settings.height == 0 || !settings.fps.is_finite() || settings.fps <= 0.0 {
        return Err("Invalid export dimensions or FPS".to_string());
    }

    let safe_duration = total_duration.max(0.1);
    let mut parts: Vec<String> = Vec::new();
    let mut supported_ops: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    // 1. Video Filtergraph
    let mut final_video_label = "vout".to_string();
    if !video_clips.is_empty() {
        parts.push(format!(
            "color=c=black:s={}x{}:r={}:d={:.3}[base_v]",
            settings.width, settings.height, settings.fps, safe_duration
        ));
        let mut current_bg = "base_v".to_string();

        for (idx, clip) in video_clips.iter().enumerate() {
            let src_in = clip.source_range.start;
            if !src_in.is_finite() || src_in < 0.0 {
                return Err(format!("Invalid source_in for clip '{}': {}", clip.id, src_in));
            }
            let duration = validate_finite_positive(clip.source_range.duration, "clip duration")?;
            let tl_in = clip.timeline_range.start;
            if !tl_in.is_finite() || tl_in < 0.0 {
                return Err(format!("Invalid timeline_in for clip '{}': {}", clip.id, tl_in));
            }

            let mut chain: Vec<String> = Vec::new();
            chain.push(format!("trim=start={:.3}:duration={:.3}", src_in, duration));
            chain.push("setpts=PTS-STARTPTS".to_string());
            supported_ops.push("trim".to_string());

            // Transform: crop, mirror, scale, opacity, position
            let mut overlay_x = "(W-w)/2".to_string();
            let mut overlay_y = "(H-h)/2".to_string();

            if let Some(ref tr) = clip.transform {
                if let Some(ref crop) = tr.crop {
                    let cw = (1.0 - (crop.left + crop.right) / 100.0).clamp(0.05, 1.0);
                    let ch = (1.0 - (crop.top + crop.bottom) / 100.0).clamp(0.05, 1.0);
                    let cx = (crop.left / 100.0).clamp(0.0, 0.95);
                    let cy = (crop.top / 100.0).clamp(0.0, 0.95);
                    chain.push(format!(
                        "crop=iw*{:.4}:ih*{:.4}:iw*{:.4}:ih*{:.4}",
                        cw, ch, cx, cy
                    ));
                    supported_ops.push("crop".to_string());
                }

                if tr.mirror.horizontal {
                    chain.push("hflip".to_string());
                    supported_ops.push("mirror_horizontal".to_string());
                }
                if tr.mirror.vertical {
                    chain.push("vflip".to_string());
                    supported_ops.push("mirror_vertical".to_string());
                }

                let sx = if tr.scale.x.is_finite() && tr.scale.x > 0.0 { tr.scale.x } else { 1.0 };
                let sy = if tr.scale.y.is_finite() && tr.scale.y > 0.0 { tr.scale.y } else { 1.0 };
                if (sx - 1.0).abs() > 0.01 || (sy - 1.0).abs() > 0.01 {
                    let target_w = ((settings.width as f64) * sx).round().max(16.0) as u32;
                    let target_h = ((settings.height as f64) * sy).round().max(16.0) as u32;
                    chain.push(format!(
                        "scale={}:{}:force_original_aspect_ratio=decrease",
                        target_w, target_h
                    ));
                    supported_ops.push("scale_transform".to_string());
                } else {
                    chain.push(format!(
                        "scale={}:{}:force_original_aspect_ratio=decrease",
                        settings.width, settings.height
                    ));
                }

                if tr.position.x.is_finite() && tr.position.x.abs() > 0.01 {
                    overlay_x = format!("(W-w)/2+W*{:.4}", tr.position.x / 100.0);
                    supported_ops.push("position_transform".to_string());
                }
                if tr.position.y.is_finite() && tr.position.y.abs() > 0.01 {
                    overlay_y = format!("(H-h)/2+H*{:.4}", tr.position.y / 100.0);
                    supported_ops.push("position_transform".to_string());
                }

                if tr.opacity.is_finite() && tr.opacity < 0.99 {
                    let alpha = tr.opacity.clamp(0.0, 1.0);
                    chain.push(format!("format=rgba,colorchannelmixer=aa={:.3}", alpha));
                    supported_ops.push("opacity".to_string());
                }

                if tr.rotation.is_finite() && tr.rotation.abs() > 0.1 {
                    warnings.push(format!(
                        "Clip '{}' rotation ({:.1} deg) is approximated/omitted in current FFmpeg pipeline.",
                        clip.id, tr.rotation
                    ));
                }
            } else {
                chain.push(format!(
                    "scale={}:{}:force_original_aspect_ratio=decrease",
                    settings.width, settings.height
                ));
            }

            // Color grading: exposure -> brightness, contrast, saturation, temperature
            if let Some(ref cg) = clip.color_grade {
                if cg.enabled.unwrap_or(true) {
                    let exp = cg.exposure.unwrap_or(0.0).clamp(-5.0, 5.0);
                    let brightness = (exp * 0.15).clamp(-1.0, 1.0);
                    let contrast_pct = cg.contrast.unwrap_or(0.0).clamp(-100.0, 100.0);
                    let contrast = (1.0 + contrast_pct / 100.0).clamp(0.1, 3.0);
                    let sat_pct = cg.saturation.unwrap_or(0.0).clamp(-100.0, 200.0);
                    let saturation = (1.0 + sat_pct / 100.0).clamp(0.0, 3.0);

                    if brightness.abs() > 0.005 || (contrast - 1.0).abs() > 0.005 || (saturation - 1.0).abs() > 0.005 {
                        chain.push(format!(
                            "eq=brightness={:.3}:contrast={:.3}:saturation={:.3}",
                            brightness, contrast, saturation
                        ));
                        supported_ops.push("color_grade_eq".to_string());
                    }

                    let temp = cg.temperature.unwrap_or(0.0).clamp(-100.0, 100.0);
                    if temp.abs() > 1.0 {
                        let rs = (temp / 100.0) * 0.25;
                        let bs = -(temp / 100.0) * 0.25;
                        chain.push(format!("colorbalance=rm={:.3}:bm={:.3}", rs, bs));
                        supported_ops.push("color_temperature".to_string());
                    }
                }
            }

            // Video fades
            if let Some(fi) = clip.fade_in {
                if fi.is_finite() && fi > 0.02 {
                    chain.push(format!("fade=t=in:st=0:d={:.3}", fi.min(duration)));
                    supported_ops.push("video_fade_in".to_string());
                }
            }
            if let Some(fo) = clip.fade_out {
                if fo.is_finite() && fo > 0.02 {
                    let st = (duration - fo).max(0.0);
                    chain.push(format!("fade=t=out:st={:.3}:d={:.3}", st, fo.min(duration)));
                    supported_ops.push("video_fade_out".to_string());
                }
            }

            // Text overlay
            if let Some(ref txt) = clip.text_overlay {
                if !txt.text.trim().is_empty() {
                    let escaped = escape_ffmpeg_text(&txt.text);
                    let fsize = txt.font_size.unwrap_or(36.0).clamp(8.0, 240.0) as u32;
                    let fcolor = txt.color.as_deref().unwrap_or("white");
                    let y_expr = match txt.position.as_deref() {
                        Some("top") => "h*0.12",
                        Some("center") => "(h-text_h)/2",
                        _ => "h*0.82",
                    };
                    chain.push(format!(
                        "drawtext=text='{}':fontsize={}:fontcolor={}:x=(w-text_w)/2:y={}",
                        escaped, fsize, fcolor, y_expr
                    ));
                    supported_ops.push("text_overlay".to_string());
                }
            }

            chain.push(format!("fps={}", settings.fps));

            let v_label = format!("v{}", idx);
            let next_bg = format!("bg{}", idx);
            parts.push(format!("[{}:v]{}[{}]", idx, chain.join(","), v_label));
            parts.push(format!(
                "[{}][{}]overlay=x={}:y={}:enable='between(t,{:.3},{:.3})'[{}]",
                current_bg,
                v_label,
                overlay_x,
                overlay_y,
                tl_in,
                tl_in + duration,
                next_bg
            ));
            current_bg = next_bg;
        }

        final_video_label = current_bg;
    } else {
        parts.push(format!(
            "color=c=black:s={}x{}:r={}:d={:.3}[vout]",
            settings.width, settings.height, settings.fps, safe_duration
        ));
    }

    // 2. Audio Filtergraph
    let mut audio_map: Option<String> = None;
    if !audio_clips.is_empty() {
        let base_idx = video_clips.len();
        let mut mixed_labels: Vec<String> = Vec::new();

        for (idx, clip) in audio_clips.iter().enumerate() {
            let in_idx = base_idx + idx;
            let src_in = clip.source_range.start;
            let duration = validate_finite_positive(clip.source_range.duration, "audio duration")?;
            let delay_ms = (clip.timeline_range.start.max(0.0) * 1000.0).round() as u64;
            let vol = if clip.volume.is_finite() && clip.volume >= 0.0 {
                clip.volume.min(4.0)
            } else {
                1.0
            };

            let mut a_chain = vec![
                format!("atrim=start={:.3}:duration={:.3}", src_in, duration),
                "asetpts=PTS-STARTPTS".to_string(),
                "aresample=48000".to_string(),
                "aformat=sample_fmts=fltp:channel_layouts=stereo".to_string(),
                format!("volume={:.3}", vol),
            ];

            if let Some(fi) = clip.fade_in {
                if fi.is_finite() && fi > 0.02 {
                    a_chain.push(format!("afade=t=in:st=0:d={:.3}", fi.min(duration)));
                    supported_ops.push("audio_fade_in".to_string());
                }
            }
            if let Some(fo) = clip.fade_out {
                if fo.is_finite() && fo > 0.02 {
                    let st = (duration - fo).max(0.0);
                    a_chain.push(format!("afade=t=out:st={:.3}:d={:.3}", st, fo.min(duration)));
                    supported_ops.push("audio_fade_out".to_string());
                }
            }

            a_chain.push(format!("adelay={}|{}", delay_ms, delay_ms));

            let a_label = format!("a{}", idx);
            parts.push(format!("[{}:a]{}[{}]", in_idx, a_chain.join(","), a_label));
            mixed_labels.push(format!("[{}]", a_label));
            supported_ops.push("audio_mix".to_string());
        }

        parts.push(format!(
            "{}amix=inputs={}:dropout_transition=0:normalize=0[aout]",
            mixed_labels.join(""),
            audio_clips.len()
        ));
        audio_map = Some("[aout]".to_string());
    }

    supported_ops.sort();
    supported_ops.dedup();

    Ok(BuiltFiltergraph {
        filter_complex: parts.join(";"),
        video_map: format!("[{}]", final_video_label),
        audio_map,
        supported_operations: supported_ops,
        warnings,
        total_duration: safe_duration,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::timeline::{
        BlendMode, ClipTransform, CropOptions, ExportColorGrade, ExportTextOverlay, MirrorOptions,
        TimeRange, TrackType, Vec2D,
    };

    fn dummy_video_clip(id: &str) -> TimelineClip {
        TimelineClip {
            id: id.to_string(),
            name: "clip.mp4".to_string(),
            asset_id: "a1".to_string(),
            track_id: "v1".to_string(),
            clip_type: TrackType::Video,
            timeline_range: TimeRange::new(0.0, 5.0),
            source_range: TimeRange::new(1.0, 5.0),
            speed: 1.0,
            volume: 1.0,
            linked_clip_id: None,
            color: "#3b82f6".to_string(),
            muted: false,
            disabled: false,
            file_path: Some("/tmp/clip.mp4".to_string()),
            transform: None,
            color_grade: None,
            text_overlay: None,
            fade_in: None,
            fade_out: None,
        }
    }

    #[test]
    fn test_filtergraph_transforms_color_text_and_audio() {
        let mut vc = dummy_video_clip("v1");
        vc.transform = Some(ClipTransform {
            position: Vec2D::new(20.0, -15.0),
            scale: Vec2D::new(0.3, 0.3),
            rotation: 0.0,
            anchor: Vec2D::new(0.5, 0.5),
            opacity: 0.85,
            blend_mode: BlendMode::Normal,
            mirror: MirrorOptions { horizontal: true, vertical: false },
            crop: Some(CropOptions { top: 5.0, bottom: 5.0, left: 0.0, right: 0.0 }),
            keyframes: None,
        });
        vc.color_grade = Some(ExportColorGrade {
            enabled: Some(true),
            exposure: Some(0.5),
            contrast: Some(20.0),
            saturation: Some(15.0),
            temperature: Some(18.0),
            tint: None,
            lut_name: None,
        });
        vc.text_overlay = Some(ExportTextOverlay {
            text: "Hello: 100% 'Filmcraft'".to_string(),
            font_size: Some(42.0),
            color: Some("white".to_string()),
            position: Some("bottom".to_string()),
        });
        vc.fade_in = Some(0.5);

        let mut ac = dummy_video_clip("a1");
        ac.clip_type = TrackType::Audio;
        ac.fade_out = Some(0.5);

        let fg = build_filtergraph(&[vc], &[ac], &ExportSettings {
            output_path: "/tmp/out.mp4".to_string(),
            width: 1920,
            height: 1080,
            fps: 30.0,
            video_bitrate_kbps: None,
            format: "mp4".to_string(),
            codec: "h264".to_string(),
        }, 5.0).expect("filtergraph should build");

        assert!(fg.filter_complex.contains("hflip"));
        assert!(fg.filter_complex.contains("eq=brightness="));
        assert!(fg.filter_complex.contains("colorbalance=rm="));
        assert!(fg.filter_complex.contains("drawtext=text='Hello\\: 100\\% \\'Filmcraft\\''"));
        assert!(fg.filter_complex.contains("aresample=48000"));
        assert!(fg.filter_complex.contains("afade=t=out"));
        assert!(fg.supported_operations.contains(&"color_grade_eq".to_string()));
        assert!(fg.supported_operations.contains(&"text_overlay".to_string()));
    }

    #[test]
    fn test_rejects_invalid_duration() {
        let mut vc = dummy_video_clip("bad");
        vc.source_range.duration = 0.0;
        let err = build_filtergraph(&[vc], &[], &ExportSettings {
            output_path: "/tmp/out.mp4".to_string(),
            width: 1920,
            height: 1080,
            fps: 30.0,
            video_bitrate_kbps: None,
            format: "mp4".to_string(),
            codec: "h264".to_string(),
        }, 5.0).unwrap_err();
        assert!(err.contains("duration"));
    }
}
