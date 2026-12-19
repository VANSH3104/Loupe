use crate::composition::{FlattenedOverlayKind, PreparedOverlay};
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
    build_composition_filtergraph(video_clips, audio_clips, &[], settings, total_duration)
}

fn format_ffmpeg_hex_color(color: Option<&str>, opacity: f64) -> String {
    let alpha = opacity.clamp(0.0, 1.0);
    let hex = color.unwrap_or("#ffffff").trim();
    if let Some(stripped) = hex.strip_prefix('#') {
        if stripped.len() == 6 && stripped.chars().all(|c| c.is_ascii_hexdigit()) {
            return format!("0x{}@{:.2}", stripped, alpha);
        }
    }
    if hex.starts_with("0x") {
        return format!("{}@{:.2}", hex, alpha);
    }
    format!("white@{:.2}", alpha)
}

/// Builds a validated FFmpeg filter_complex graph combining video/audio clips and
/// flattened CreativeElement overlays (shapes, images, and standalone text) in z-order.
pub fn build_composition_filtergraph(
    video_clips: &[TimelineClip],
    audio_clips: &[TimelineClip],
    overlays: &[PreparedOverlay],
    settings: &ExportSettings,
    total_duration: f64,
) -> Result<BuiltFiltergraph, String> {
    if video_clips.is_empty() && audio_clips.is_empty() && overlays.is_empty() {
        return Err("Cannot build filtergraph: no active video, audio, or creative overlays".to_string());
    }
    if settings.width == 0 || settings.height == 0 || !settings.fps.is_finite() || settings.fps <= 0.0 {
        return Err("Invalid export dimensions or FPS".to_string());
    }

    let safe_duration = total_duration.max(0.1);
    let mut parts: Vec<String> = Vec::new();
    let mut supported_ops: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    // 1. Video & Creative Overlay Filtergraph
    let has_visual = !video_clips.is_empty() || !overlays.is_empty();
    let mut final_video_label = "vout".to_string();
    if has_visual {
        parts.push(format!(
            "color=c=black:s={}x{}:r={}:d={:.3}[base_v]",
            settings.width, settings.height, settings.fps, safe_duration
        ));
        let mut current_bg = "base_v".to_string();

        let file_backed_overlay_count = overlays
            .iter()
            .filter(|prep| {
                (prep.overlay.kind == FlattenedOverlayKind::Shape
                    || prep.overlay.kind == FlattenedOverlayKind::Image)
                    && prep.asset_path.is_some()
            })
            .count();
        let mut next_matte_input_idx =
            video_clips.len() + audio_clips.len() + file_backed_overlay_count;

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

            // Transform: slot placement (Grid layouts) OR normal clip transform
            let mut overlay_x = "(W-w)/2".to_string();
            let mut overlay_y = "(H-h)/2".to_string();

            if let Some(ref placement) = clip.slot_placement {
                let draw_r = &placement.draw_rect;
                let clip_r = &placement.clip_rect;

                if let Some(ref tr) = clip.transform {
                    if tr.mirror.horizontal {
                        chain.push("hflip".to_string());
                        supported_ops.push("mirror_horizontal".to_string());
                    }
                    if tr.mirror.vertical {
                        chain.push("vflip".to_string());
                        supported_ops.push("mirror_vertical".to_string());
                    }
                }

                // 1. Scale the source video to draw_rect size
                let draw_w = (draw_r.width.round() as i64).max(2);
                let draw_h = (draw_r.height.round() as i64).max(2);
                let even_draw_w = if draw_w % 2 != 0 { draw_w + 1 } else { draw_w };
                let even_draw_h = if draw_h % 2 != 0 { draw_h + 1 } else { draw_h };

                chain.push(format!("scale={}:{}", even_draw_w, even_draw_h));
                supported_ops.push("slot_scale".to_string());

                // 2. Visible intersection with clip_rect
                let vis_left = draw_r.x.max(clip_r.x);
                let vis_top = draw_r.y.max(clip_r.y);
                let vis_right = (draw_r.x + draw_r.width).min(clip_r.x + clip_r.width);
                let vis_bottom = (draw_r.y + draw_r.height).min(clip_r.y + clip_r.height);

                let vis_w = (vis_right - vis_left).max(0.0);
                let vis_h = (vis_bottom - vis_top).max(0.0);

                if vis_w > 0.0 && vis_h > 0.0 {
                    let crop_x = (vis_left - draw_r.x).max(0.0).round() as i64;
                    let crop_y = (vis_top - draw_r.y).max(0.0).round() as i64;
                    let crop_w = (vis_w.round() as i64).max(2);
                    let crop_h = (vis_h.round() as i64).max(2);
                    let even_crop_w = if crop_w % 2 != 0 { crop_w + 1 } else { crop_w };
                    let even_crop_h = if crop_h % 2 != 0 { crop_h + 1 } else { crop_h };

                    chain.push(format!("crop={}:{}:{}:{}", even_crop_w, even_crop_h, crop_x, crop_y));
                    supported_ops.push("slot_crop".to_string());

                    overlay_x = format!("{:.0}", vis_left.round());
                    overlay_y = format!("{:.0}", vis_top.round());
                    supported_ops.push("slot_position".to_string());
                } else {
                    chain.push("crop=2:2:0:0,format=rgba,colorchannelmixer=aa=0.0".to_string());
                    overlay_x = "0".to_string();
                    overlay_y = "0".to_string();
                }

                if let Some(ref tr) = clip.transform {
                    if tr.opacity.is_finite() && tr.opacity < 0.99 {
                        let alpha = tr.opacity.clamp(0.0, 1.0);
                        chain.push(format!("format=rgba,colorchannelmixer=aa={:.3}", alpha));
                        supported_ops.push("opacity".to_string());
                    }
                }
            } else if let Some(ref tr) = clip.transform {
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
            let has_matte = clip
                .matte_mask_path
                .as_deref()
                .map(|p| std::path::Path::new(p).exists())
                .unwrap_or(false);
            if has_matte {
                let matte_in_idx = next_matte_input_idx;
                next_matte_input_idx += 1;
                let v_raw_label = format!("v{}_raw", idx);
                let v_scaled_label = format!("v{}_sc", idx);
                let v_rgba_label = format!("v{}_rgba", idx);
                let m_raw_label = format!("m{}_raw", idx);
                let m_scaled_label = format!("m{}_sc", idx);
                parts.push(format!("[{}:v]{}[{}]", idx, chain.join(","), v_raw_label));
                let mut m_chain = vec!["format=gray".to_string()];
                if clip.matte_invert {
                    m_chain.push("negate".to_string());
                }
                m_chain.push(format!("setpts=PTS-STARTPTS+{:.3}/TB", tl_in));
                m_chain.push(format!("fps={}", settings.fps));
                parts.push(format!("[{}:v]{}[{}]", matte_in_idx, m_chain.join(","), m_raw_label));
                parts.push(format!(
                    "[{}][{}]scale2ref[{}][{}]",
                    m_raw_label, v_raw_label, m_scaled_label, v_scaled_label
                ));
                parts.push(format!("[{}]format=rgba[{}]", v_scaled_label, v_rgba_label));
                parts.push(format!(
                    "[{rgba}][{mask}]alphamerge[{out}]",
                    rgba = v_rgba_label,
                    mask = m_scaled_label,
                    out = v_label
                ));
                supported_ops.push("matte_alphamerge".to_string());
            } else {
                parts.push(format!("[{}:v]{}[{}]", idx, chain.join(","), v_label));
            }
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

        // Composite flattened overlays (Shape PNGs, Image inputs, Text drawtext) in sorted z_order
        let mut next_overlay_input_idx = video_clips.len() + audio_clips.len();
        for (ov_idx, prep) in overlays.iter().enumerate() {
            let ov = &prep.overlay;
            let ov_end = ov.start + ov.duration;
            let next_bg = format!("ov_bg_{}", ov_idx);

            match ov.kind {
                FlattenedOverlayKind::Shape => {
                    let in_idx = next_overlay_input_idx;
                    next_overlay_input_idx += 1;
                    let sx = if ov.scale_x.is_finite() && ov.scale_x > 0.0 { ov.scale_x } else { 1.0 };
                    let sy = if ov.scale_y.is_finite() && ov.scale_y > 0.0 { ov.scale_y } else { 1.0 };
                    let ov_label = format!("ov_s_{}", ov_idx);
                    let mut chain = vec!["format=rgba".to_string()];
                    if (sx - 1.0).abs() > 0.01 || (sy - 1.0).abs() > 0.01 {
                        chain.push(format!("scale=trunc(iw*{:.4}):trunc(ih*{:.4})", sx, sy));
                    }
                    chain.push(format!("fps={}", settings.fps));
                    parts.push(format!("[{}:v]{}[{}]", in_idx, chain.join(","), ov_label));
                    parts.push(format!(
                        "[{}][{}]overlay=x=(W-w)/2+({:.2}):y=(H-h)/2+({:.2}):enable='between(t,{:.3},{:.3})'[{}]",
                        current_bg, ov_label, ov.x, ov.y, ov.start, ov_end, next_bg
                    ));
                    supported_ops.push("shape_overlay".to_string());
                }
                FlattenedOverlayKind::Image => {
                    let in_idx = next_overlay_input_idx;
                    next_overlay_input_idx += 1;
                    let ov_label = format!("ov_i_{}", ov_idx);
                    let mut chain = Vec::new();
                    let sx = if ov.scale_x.is_finite() && ov.scale_x > 0.0 { ov.scale_x } else { 1.0 };
                    let sy = if ov.scale_y.is_finite() && ov.scale_y > 0.0 { ov.scale_y } else { 1.0 };
                    let target_w = ((settings.width as f64) * sx).round().max(16.0) as u32;
                    let target_h = ((settings.height as f64) * sy).round().max(16.0) as u32;

                    match ov.fit.as_deref().unwrap_or("contain") {
                        "cover" => {
                            chain.push(format!(
                                "scale={}:{}:force_original_aspect_ratio=increase,crop={}:{}",
                                target_w, target_h, target_w, target_h
                            ));
                        }
                        "fill" => {
                            chain.push(format!("scale={}:{}", target_w, target_h));
                        }
                        _ => {
                            chain.push(format!(
                                "scale={}:{}:force_original_aspect_ratio=decrease",
                                target_w, target_h
                            ));
                        }
                    }
                    chain.push("format=rgba".to_string());
                    if ov.opacity < 0.99 {
                        chain.push(format!("colorchannelmixer=aa={:.3}", ov.opacity.clamp(0.0, 1.0)));
                    }
                    if ov.rotation.is_finite() && ov.rotation.abs() > 0.05 {
                        let rad = ov.rotation.to_radians();
                        chain.push(format!(
                            "rotate={:.6}:ow=rotw({:.6}):oh=roth({:.6}):c=none",
                            rad, rad, rad
                        ));
                        supported_ops.push("image_rotation".to_string());
                    }
                    chain.push(format!("fps={}", settings.fps));
                    parts.push(format!("[{}:v]{}[{}]", in_idx, chain.join(","), ov_label));
                    parts.push(format!(
                        "[{}][{}]overlay=x=(W-w)/2+({:.2}):y=(H-h)/2+({:.2}):enable='between(t,{:.3},{:.3})'[{}]",
                        current_bg, ov_label, ov.x, ov.y, ov.start, ov_end, next_bg
                    ));
                    supported_ops.push("image_overlay".to_string());
                }
                FlattenedOverlayKind::Text => {
                    let text_val = ov.text.as_deref().unwrap_or("").trim();
                    if text_val.is_empty() {
                        continue;
                    }
                    let escaped = escape_ffmpeg_text(text_val);
                    let fsize = (ov.font_size.unwrap_or(48.0) * ov.scale_y.max(0.1)).clamp(8.0, 240.0) as u32;
                    let font_color = format_ffmpeg_hex_color(ov.color.as_deref(), ov.opacity);
                    let font_opt = ov
                        .font_family
                        .as_deref()
                        .filter(|f| !f.trim().is_empty())
                        .map(|f| format!(":font='{}'", escape_ffmpeg_text(f.trim())))
                        .unwrap_or_default();

                    if ov.rotation.is_finite() && ov.rotation.abs() > 0.05 {
                        let rad = ov.rotation.to_radians();
                        let box_w = settings.width.min(2048);
                        let box_h = (fsize * 4).clamp(64, settings.height.min(1024));
                        let txt_label = format!("ov_t_{}", ov_idx);
                        let inner_x = match ov.text_align.as_deref() {
                            Some("left") => "16",
                            Some("right") => "w-text_w-16",
                            _ => "(w-text_w)/2",
                        };
                        parts.push(format!(
                            "color=c=black@0.0:s={}x{}:r={}:d={:.3},format=rgba,drawtext=text='{}'{}:fontsize={}:fontcolor={}:x={}:y=(h-text_h)/2,rotate={:.6}:ow=rotw({:.6}):oh=roth({:.6}):c=none[{}]",
                            box_w, box_h, settings.fps, safe_duration,
                            escaped, font_opt, fsize, font_color, inner_x,
                            rad, rad, rad, txt_label
                        ));
                        parts.push(format!(
                            "[{}][{}]overlay=x=(W-w)/2+({:.2}):y=(H-h)/2+({:.2}):enable='between(t,{:.3},{:.3})'[{}]",
                            current_bg, txt_label, ov.x, ov.y, ov.start, ov_end, next_bg
                        ));
                        supported_ops.push("text_rotation".to_string());
                    } else {
                        let x_expr = match ov.text_align.as_deref() {
                            Some("left") => format!("16+({:.2})", ov.x),
                            Some("right") => format!("w-text_w-16+({:.2})", ov.x),
                            _ => format!("(w-text_w)/2+({:.2})", ov.x),
                        };
                        let y_expr = format!("(h-text_h)/2+({:.2})", ov.y);
                        parts.push(format!(
                            "[{}]drawtext=text='{}'{}:fontsize={}:fontcolor={}:x={}:y={}:enable='between(t,{:.3},{:.3})'[{}]",
                            current_bg, escaped, font_opt, fsize, font_color, x_expr, y_expr, ov.start, ov_end, next_bg
                        ));
                    }
                    supported_ops.push("text_element_overlay".to_string());
                }
            }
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
            slot_placement: None,
            resolved_composition: None,
            stage_slots: None,
            matte_mask_path: None,
            matte_invert: false,
        }
    }

    #[test]
    fn test_filtergraph_matte_alphamerge_and_invert() {
        let tmp = std::env::temp_dir().join("loupe_test_matte_mask.png");
        std::fs::write(&tmp, b"png").expect("write temp mask");
        let mut clip = dummy_video_clip("v_cutout");
        clip.matte_mask_path = Some(tmp.to_string_lossy().to_string());
        clip.matte_invert = true;
        let settings = ExportSettings {
            output_path: "/tmp/out.mp4".to_string(),
            width: 1920,
            height: 1080,
            fps: 30.0,
            video_bitrate_kbps: None,
            format: "mp4".to_string(),
            codec: "h264".to_string(),
            ten_bit: false,
        };
        let fg = build_filtergraph(&[clip], &[], &settings, 5.0)
            .expect("filtergraph should build");
        let _ = std::fs::remove_file(&tmp);
        assert!(fg.filter_complex.contains("alphamerge"));
        assert!(fg.filter_complex.contains("scale2ref"));
        assert!(fg.filter_complex.contains("negate"));
        assert!(fg.supported_operations.iter().any(|op| op == "matte_alphamerge"));
    }

    #[test]
    fn test_filtergraph_grid_slot_placement() {
        use crate::timeline::{ExportSlotPlacement, ExportSlotRect};

        let mut vc = dummy_video_clip("v1");
        // Hero 50%x100% cell of a 1920x1080 canvas
        // In Cover mode: draw_rect is [-480, 0, 1920, 1080], clip_rect is [0, 0, 960, 1080]
        vc.slot_placement = Some(ExportSlotPlacement {
            draw_rect: ExportSlotRect {
                x: -480.0,
                y: 0.0,
                width: 1920.0,
                height: 1080.0,
            },
            clip_rect: ExportSlotRect {
                x: 0.0,
                y: 0.0,
                width: 960.0,
                height: 1080.0,
            },
        });

        let fg = build_filtergraph(&[vc], &[], &ExportSettings {
            output_path: "/tmp/out.mp4".to_string(),
            width: 1920,
            height: 1080,
            fps: 30.0,
            video_bitrate_kbps: None,
            format: "mp4".to_string(),
            codec: "h264".to_string(),
            ten_bit: false,
        }, 5.0).expect("filtergraph should build for slot");

        assert!(fg.filter_complex.contains("scale=1920:1080"));
        // Cropped to visible cell area (960x1080) with crop_x=480, crop_y=0
        assert!(fg.filter_complex.contains("crop=960:1080:480:0"));
        // Overlaid at cell origin (0, 0)
        assert!(fg.filter_complex.contains("overlay=x=0:y=0"));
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
            text: "Hello: 100% 'Loupe'".to_string(),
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
            ten_bit: false,
        }, 5.0).expect("filtergraph should build");

        assert!(fg.filter_complex.contains("hflip"));
        assert!(fg.filter_complex.contains("eq=brightness="));
        assert!(fg.filter_complex.contains("colorbalance=rm="));
        assert!(fg.filter_complex.contains("drawtext=text='Hello\\: 100\\% \\'Loupe\\''"));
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
            ten_bit: false,
        }, 5.0).unwrap_err();
        assert!(err.contains("duration"));
    }

    #[test]
    fn test_composition_filtergraph_with_shapes_images_and_text() {
        use crate::composition::{FlattenedOverlay, FlattenedOverlayKind, PreparedOverlay};
        use std::path::PathBuf;

        let overlays = vec![
            PreparedOverlay {
                overlay: FlattenedOverlay {
                    id: "rect-1".to_string(),
                    kind: FlattenedOverlayKind::Shape,
                    start: 0.5,
                    duration: 4.0,
                    z_order: 1,
                    x: 25.0,
                    y: -10.0,
                    scale_x: 1.0,
                    scale_y: 1.0,
                    rotation: 0.0,
                    opacity: 0.85,
                    src: None,
                    fit: None,
                    shape_kind: Some("rectangle".to_string()),
                    width: Some(200.0),
                    height: Some(100.0),
                    fill: Some("#6366f1".to_string()),
                    stroke: None,
                    stroke_width: None,
                    corner_radius: Some(8.0),
                    text: None,
                    font_family: None,
                    font_size: None,
                    color: None,
                    text_align: None,
                    content_hash: None,
                },
                asset_path: Some(PathBuf::from("/tmp/rect-1.png")),
                cache_hit: false,
            },
            PreparedOverlay {
                overlay: FlattenedOverlay {
                    id: "txt-1".to_string(),
                    kind: FlattenedOverlayKind::Text,
                    start: 1.0,
                    duration: 3.0,
                    z_order: 2,
                    x: 0.0,
                    y: 40.0,
                    scale_x: 1.0,
                    scale_y: 1.0,
                    rotation: 0.0,
                    opacity: 0.9,
                    src: None,
                    fit: None,
                    shape_kind: None,
                    width: None,
                    height: None,
                    fill: None,
                    stroke: None,
                    stroke_width: None,
                    corner_radius: None,
                    text: Some("Loupe Studio 100%".to_string()),
                    font_family: Some("Inter".to_string()),
                    font_size: Some(48.0),
                    color: Some("#ffffff".to_string()),
                    text_align: Some("center".to_string()),
                    content_hash: None,
                },
                asset_path: None,
                cache_hit: false,
            },
        ];

        // Overlay-only composition (0 video clips) at 9:16 60fps
        let fg = build_composition_filtergraph(
            &[],
            &[],
            &overlays,
            &ExportSettings {
                output_path: "/tmp/comp.mp4".to_string(),
                width: 1080,
                height: 1920,
                fps: 60.0,
                video_bitrate_kbps: None,
                format: "mp4".to_string(),
                codec: "h264".to_string(),
                ten_bit: false,
            },
            5.0,
        )
        .expect("composition filtergraph");

        assert!(fg.filter_complex.contains("color=c=black:s=1080x1920:r=60:d=5.000"));
        assert!(fg.filter_complex.contains("between(t,0.500,4.500)"));
        assert!(fg.filter_complex.contains("drawtext=text='Loupe Studio 100\\%'"));
        assert!(fg.supported_operations.contains(&"shape_overlay".to_string()));
        assert!(fg.supported_operations.contains(&"text_element_overlay".to_string()));
    }
}
