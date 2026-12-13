use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const MAX_CACHED_ASSETS: usize = 256;
const MAX_SHAPE_DIMENSION: u32 = 4096;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FlattenedOverlayKind {
    Shape,
    Text,
    Image,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FlattenedOverlay {
    pub id: String,
    pub kind: FlattenedOverlayKind,
    #[serde(default)]
    pub start: f64,
    #[serde(default = "default_duration")]
    pub duration: f64,
    #[serde(default)]
    pub z_order: i32,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(default = "default_one")]
    pub scale_x: f64,
    #[serde(default = "default_one")]
    pub scale_y: f64,
    #[serde(default)]
    pub rotation: f64,
    #[serde(default = "default_one")]
    pub opacity: f64,
    // Image fields
    #[serde(default)]
    pub src: Option<String>,
    #[serde(default)]
    pub fit: Option<String>,
    // Shape fields
    #[serde(default)]
    pub shape_kind: Option<String>,
    #[serde(default)]
    pub width: Option<f64>,
    #[serde(default)]
    pub height: Option<f64>,
    #[serde(default)]
    pub fill: Option<String>,
    #[serde(default)]
    pub stroke: Option<String>,
    #[serde(default)]
    pub stroke_width: Option<f64>,
    #[serde(default)]
    pub corner_radius: Option<f64>,
    // Text fields
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub font_family: Option<String>,
    #[serde(default)]
    pub font_size: Option<f64>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub text_align: Option<String>,
    #[serde(default)]
    pub content_hash: Option<String>,
}

fn default_duration() -> f64 {
    5.0
}
fn default_one() -> f64 {
    1.0
}

#[derive(Debug, Clone)]
pub struct PreparedOverlay {
    pub overlay: FlattenedOverlay,
    /// Path to rasterized PNG (for Shape) or validated source file (for Image). None for Text (uses drawtext).
    pub asset_path: Option<PathBuf>,
    pub cache_hit: bool,
}

#[derive(Debug)]
pub struct PreparedOverlayBatch {
    pub items: Vec<PreparedOverlay>,
    pub job_temp_paths: Vec<PathBuf>,
    pub cache_hits: usize,
    pub generated_count: usize,
}

impl PreparedOverlayBatch {
    pub fn cleanup_job_temps(&self) {
        for p in &self.job_temp_paths {
            let _ = fs::remove_file(p);
        }
    }
}

pub fn parse_hex_rgba(hex: &str, default_rgb: [u8; 3]) -> [u8; 4] {
    let trimmed = hex.trim().trim_start_matches('#');
    if trimmed.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&trimmed[0..2], 16),
            u8::from_str_radix(&trimmed[2..4], 16),
            u8::from_str_radix(&trimmed[4..6], 16),
        ) {
            return [r, g, b, 255];
        }
    } else if trimmed.len() == 8 {
        if let (Ok(r), Ok(g), Ok(b), Ok(a)) = (
            u8::from_str_radix(&trimmed[0..2], 16),
            u8::from_str_radix(&trimmed[2..4], 16),
            u8::from_str_radix(&trimmed[4..6], 16),
            u8::from_str_radix(&trimmed[6..8], 16),
        ) {
            return [r, g, b, a];
        }
    }
    [default_rgb[0], default_rgb[1], default_rgb[2], 255]
}

pub fn compute_overlay_hash(overlay: &FlattenedOverlay) -> String {
    if let Some(ref h) = overlay.content_hash {
        if !h.trim().is_empty() {
            return h.trim().to_string();
        }
    }
    let serialized = serde_json::to_string(overlay).unwrap_or_default();
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in serialized.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:016x}", hash)
}

/// Deterministic RGBA pixel rasterizer for Shape overlays (rectangle with corner radius, or ellipse).
/// Supports positive and negative rotation around the shape's visual center with dynamic bounding-box expansion.
pub fn rasterize_shape_rgba(overlay: &FlattenedOverlay) -> Result<(u32, u32, Vec<u8>), String> {
    let raw_w = overlay.width.unwrap_or(200.0);
    let raw_h = overlay.height.unwrap_or(200.0);
    if !raw_w.is_finite() || raw_w <= 0.0 || !raw_h.is_finite() || raw_h <= 0.0 {
        return Err(format!("Invalid shape dimensions for '{}': {}x{}", overlay.id, raw_w, raw_h));
    }
    let wf = raw_w.clamp(1.0, MAX_SHAPE_DIMENSION as f64);
    let hf = raw_h.clamp(1.0, MAX_SHAPE_DIMENSION as f64);

    let shape_kind = overlay.shape_kind.as_deref().unwrap_or("rectangle");
    if shape_kind != "rectangle" && shape_kind != "ellipse" {
        return Err(format!(
            "Unsupported shape_kind '{}' for overlay '{}': only rectangle and ellipse are supported",
            shape_kind, overlay.id
        ));
    }

    let theta = if overlay.rotation.is_finite() {
        overlay.rotation.to_radians()
    } else {
        0.0
    };
    let cos_t = theta.cos();
    let sin_t = theta.sin();

    // Expand bounding box when rotated to preserve visual center and prevent clipping
    let has_rot = theta.abs() > 1e-4;
    let out_wf = if has_rot {
        (wf * cos_t.abs() + hf * sin_t.abs()).ceil() + 2.0
    } else {
        wf
    };
    let out_hf = if has_rot {
        (wf * sin_t.abs() + hf * cos_t.abs()).ceil() + 2.0
    } else {
        hf
    };
    let w = (out_wf.round() as u32).clamp(1, MAX_SHAPE_DIMENSION);
    let h = (out_hf.round() as u32).clamp(1, MAX_SHAPE_DIMENSION);

    let fill_rgba = parse_hex_rgba(overlay.fill.as_deref().unwrap_or("#ffffff"), [255, 255, 255]);
    let stroke_width = overlay.stroke_width.unwrap_or(0.0).max(0.0);
    let has_stroke = stroke_width > 0.0 && overlay.stroke.is_some();
    let stroke_rgba = if has_stroke {
        parse_hex_rgba(overlay.stroke.as_deref().unwrap_or("#ffffff"), [255, 255, 255])
    } else {
        [0, 0, 0, 0]
    };

    let mut buf = vec![0u8; (w as usize) * (h as usize) * 4];
    let radius = overlay.corner_radius.unwrap_or(0.0).max(0.0).min(wf.min(hf) / 2.0);
    let global_alpha = overlay.opacity.clamp(0.0, 1.0);
    let cx = (w as f64) / 2.0;
    let cy = (h as f64) / 2.0;
    let hw = wf / 2.0;
    let hh = hf / 2.0;

    for py in 0..h {
        for px in 0..w {
            let dx = (px as f64 + 0.5) - cx;
            let dy = (py as f64 + 0.5) - cy;
            // Inverse-rotate into shape's local coordinate frame centered at (0, 0)
            let lx = dx * cos_t + dy * sin_t;
            let ly = -dx * sin_t + dy * cos_t;

            let dist = if shape_kind == "ellipse" {
                let rx = hw.max(0.5);
                let ry = hh.max(0.5);
                let nx = lx / rx;
                let ny = ly / ry;
                let norm = (nx * nx + ny * ny).sqrt();
                (norm - 1.0) * rx.min(ry)
            } else {
                // Signed distance to rounded box centered at (0, 0)
                let qx = lx.abs() - (hw - radius);
                let qy = ly.abs() - (hh - radius);
                let out_d = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt();
                let in_d = qx.max(qy).min(0.0);
                out_d + in_d - radius
            };

            let mut pixel = [0u8, 0, 0, 0];
            if dist <= 0.5 {
                let edge_cov = (0.5 - dist).clamp(0.0, 1.0);
                let use_stroke = has_stroke && dist >= -stroke_width;
                let base = if use_stroke { stroke_rgba } else { fill_rgba };
                let alpha = ((base[3] as f64 / 255.0) * edge_cov * global_alpha * 255.0).round() as u8;
                pixel = [base[0], base[1], base[2], alpha];
            }

            let idx = ((py as usize) * (w as usize) + (px as usize)) * 4;
            buf[idx..idx + 4].copy_from_slice(&pixel);
        }
    }

    Ok((w, h, buf))
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            let mask = if (crc & 1) != 0 { 0xedb8_8320 } else { 0 };
            crc = (crc >> 1) ^ mask;
        }
    }
    !crc
}

fn adler32(data: &[u8]) -> u32 {
    let mut a = 1u32;
    let mut b = 0u32;
    for &byte in data {
        a = (a + byte as u32) % 65521;
        b = (b + a) % 65521;
    }
    (b << 16) | a
}

fn push_png_chunk(out: &mut Vec<u8>, chunk_type: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let start = out.len();
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(data);
    let c = crc32(&out[start..]);
    out.extend_from_slice(&c.to_be_bytes());
}

/// Pure-Rust PNG encoder using stored DEFLATE blocks (no external crates required).
pub fn encode_rgba_png(width: u32, height: u32, rgba: &[u8]) -> Result<Vec<u8>, String> {
    let expected = (width as usize) * (height as usize) * 4;
    if rgba.len() != expected {
        return Err(format!("RGBA length {} != expected {}", rgba.len(), expected));
    }

    let mut raw_scanlines = Vec::with_capacity((height as usize) * ((width as usize) * 4 + 1));
    let stride = (width as usize) * 4;
    for row in 0..height as usize {
        raw_scanlines.push(0); // filter type 0 (None)
        raw_scanlines.extend_from_slice(&rgba[row * stride..(row + 1) * stride]);
    }

    let mut zlib = Vec::with_capacity(raw_scanlines.len() + 64);
    zlib.push(0x78);
    zlib.push(0x01);
    let mut offset = 0usize;
    while offset < raw_scanlines.len() {
        let remaining = raw_scanlines.len() - offset;
        let block_len = remaining.min(65535);
        let is_final = offset + block_len >= raw_scanlines.len();
        zlib.push(if is_final { 1 } else { 0 });
        let len16 = block_len as u16;
        zlib.extend_from_slice(&len16.to_le_bytes());
        zlib.extend_from_slice(&(!len16).to_le_bytes());
        zlib.extend_from_slice(&raw_scanlines[offset..offset + block_len]);
        offset += block_len;
    }
    zlib.extend_from_slice(&adler32(&raw_scanlines).to_be_bytes());

    let mut png = Vec::with_capacity(zlib.len() + 64);
    png.extend_from_slice(b"\x89PNG\r\n\x1a\n");

    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.push(8); // bit depth
    ihdr.push(6); // RGBA color type
    ihdr.push(0);
    ihdr.push(0);
    ihdr.push(0);
    push_png_chunk(&mut png, b"IHDR", &ihdr);
    push_png_chunk(&mut png, b"IDAT", &zlib);
    push_png_chunk(&mut png, b"IEND", &[]);
    Ok(png)
}

pub fn get_overlay_cache_dir() -> PathBuf {
    let dir = std::env::temp_dir().join("loupe_overlay_cache");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn prune_overlay_cache(cache_dir: &Path, max_files: usize) {
    let Ok(entries) = fs::read_dir(cache_dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, u128)> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let path = e.path();
            let modified = e
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            Some((path, modified))
        })
        .collect();

    if files.len() <= max_files {
        return;
    }
    files.sort_by_key(|(_, ts)| *ts);
    let to_remove = files.len() - max_files;
    for (p, _) in files.into_iter().take(to_remove) {
        let _ = fs::remove_file(p);
    }
}

pub fn validate_overlay(overlay: &FlattenedOverlay) -> Result<(), String> {
    if overlay.id.trim().is_empty() {
        return Err("Overlay id cannot be empty".to_string());
    }
    if !overlay.start.is_finite() || overlay.start < 0.0 {
        return Err(format!("Invalid overlay start for '{}': {}", overlay.id, overlay.start));
    }
    if !overlay.duration.is_finite() || overlay.duration <= 0.0 {
        return Err(format!("Invalid overlay duration for '{}': {}", overlay.id, overlay.duration));
    }
    if !overlay.opacity.is_finite() || overlay.opacity < 0.0 || overlay.opacity > 1.0 {
        return Err(format!("Invalid overlay opacity for '{}': {}", overlay.id, overlay.opacity));
    }
    if overlay.kind == FlattenedOverlayKind::Image {
        let src = overlay.src.as_deref().unwrap_or("").trim();
        if src.is_empty() {
            return Err(format!("Missing image asset path for overlay '{}'", overlay.id));
        }
        if src.contains("..") {
            return Err(format!(
                "Invalid image asset path for '{}': parent directory traversal ('..') is disallowed",
                overlay.id
            ));
        }
        let path = Path::new(src);
        let meta = fs::metadata(path).map_err(|e| {
            format!("Missing or unreadable image asset for '{}': '{}' ({})", overlay.id, src, e)
        })?;
        if !meta.is_file() || meta.len() == 0 {
            return Err(format!(
                "Invalid image asset for '{}': '{}' must be a non-empty regular file",
                overlay.id, src
            ));
        }
    }
    Ok(())
}

/// Prepares validated overlays for FFmpeg export, generating/reusing content-hashed
/// PNG files for shape elements in the bounded cache directory.
pub fn prepare_composition_overlays(
    overlays: &[FlattenedOverlay],
    cache_dir_override: Option<&Path>,
) -> Result<PreparedOverlayBatch, String> {
    let cache_dir = cache_dir_override
        .map(PathBuf::from)
        .unwrap_or_else(get_overlay_cache_dir);
    let _ = fs::create_dir_all(&cache_dir);

    let mut sorted = overlays.to_vec();
    sorted.sort_by(|a, b| {
        a.z_order
            .cmp(&b.z_order)
            .then_with(|| a.start.partial_cmp(&b.start).unwrap_or(std::cmp::Ordering::Equal))
            .then_with(|| a.id.cmp(&b.id))
    });

    let mut items = Vec::with_capacity(sorted.len());
    let mut cache_hits = 0usize;
    let mut generated_count = 0usize;

    for overlay in sorted {
        validate_overlay(&overlay)?;
        match overlay.kind {
            FlattenedOverlayKind::Shape => {
                let hash = compute_overlay_hash(&overlay);
                let png_path = cache_dir.join(format!("loupe_shape_{}.png", hash));
                let cache_hit = png_path.exists();
                if cache_hit {
                    cache_hits += 1;
                } else {
                    let (w, h, rgba) = rasterize_shape_rgba(&overlay)?;
                    let png_bytes = encode_rgba_png(w, h, &rgba)?;
                    let tmp_path = cache_dir.join(format!("loupe_shape_{}.{}.tmp", hash, std::process::id()));
                    fs::write(&tmp_path, &png_bytes)
                        .map_err(|e| format!("Failed writing shape asset: {}", e))?;
                    fs::rename(&tmp_path, &png_path)
                        .map_err(|e| format!("Failed finalizing shape asset: {}", e))?;
                    generated_count += 1;
                }
                items.push(PreparedOverlay {
                    overlay,
                    asset_path: Some(png_path),
                    cache_hit,
                });
            }
            FlattenedOverlayKind::Image => {
                let src = overlay.src.clone().unwrap_or_default();
                items.push(PreparedOverlay {
                    overlay,
                    asset_path: Some(PathBuf::from(src)),
                    cache_hit: false,
                });
            }
            FlattenedOverlayKind::Text => {
                items.push(PreparedOverlay {
                    overlay,
                    asset_path: None,
                    cache_hit: false,
                });
            }
        }
    }

    prune_overlay_cache(&cache_dir, MAX_CACHED_ASSETS);

    Ok(PreparedOverlayBatch {
        items,
        job_temp_paths: Vec::new(),
        cache_hits,
        generated_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_shape_overlay(id: &str, shape_kind: &str) -> FlattenedOverlay {
        FlattenedOverlay {
            id: id.to_string(),
            kind: FlattenedOverlayKind::Shape,
            start: 0.5,
            duration: 3.0,
            z_order: 2,
            x: 10.0,
            y: -15.0,
            scale_x: 1.0,
            scale_y: 1.0,
            rotation: 0.0,
            opacity: 0.9,
            src: None,
            fit: None,
            shape_kind: Some(shape_kind.to_string()),
            width: Some(64.0),
            height: Some(64.0),
            fill: Some("#ff0000".to_string()),
            stroke: Some("#ffffff".to_string()),
            stroke_width: Some(2.0),
            corner_radius: Some(8.0),
            text: None,
            font_family: None,
            font_size: None,
            color: None,
            text_align: None,
            content_hash: None,
        }
    }

    #[test]
    fn test_rasterize_shape_rgba_and_png_encoding() {
        let rect = sample_shape_overlay("rect-1", "rectangle");
        let (w, h, rgba) = rasterize_shape_rgba(&rect).expect("rect rasterize");
        assert_eq!((w, h), (64, 64));
        assert_eq!(rgba.len(), 64 * 64 * 4);
        // Center pixel should be fill color (#ff0000) with opacity applied
        let center_idx = ((32 * 64) + 32) * 4;
        assert_eq!(rgba[center_idx], 255);
        assert_eq!(rgba[center_idx + 1], 0);
        assert_eq!(rgba[center_idx + 2], 0);
        assert!(rgba[center_idx + 3] > 200);

        let png = encode_rgba_png(w, h, &rgba).expect("png encode");
        assert_eq!(&png[0..8], b"\x89PNG\r\n\x1a\n");

        let ellipse = sample_shape_overlay("ell-1", "ellipse");
        let (_, _, ell_rgba) = rasterize_shape_rgba(&ellipse).expect("ellipse rasterize");
        // Corner pixel (0,0) outside ellipse should be transparent
        assert_eq!(ell_rgba[3], 0);
    }

    #[test]
    fn test_overlay_cache_hits_and_missing_image_error() {
        let cache_dir = std::env::temp_dir().join(format!("loupe_m11_cache_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&cache_dir);

        let rect = sample_shape_overlay("cached-rect", "rectangle");
        let b1 = prepare_composition_overlays(&[rect.clone()], Some(&cache_dir)).expect("first pass");
        assert_eq!(b1.generated_count, 1);
        assert_eq!(b1.cache_hits, 0);

        let b2 = prepare_composition_overlays(&[rect], Some(&cache_dir)).expect("second pass");
        assert_eq!(b2.generated_count, 0);
        assert_eq!(b2.cache_hits, 1);

        let missing_img = FlattenedOverlay {
            kind: FlattenedOverlayKind::Image,
            src: Some("/tmp/does_not_exist_m11.png".to_string()),
            ..sample_shape_overlay("missing-img", "rectangle")
        };
        let err = prepare_composition_overlays(&[missing_img], Some(&cache_dir)).unwrap_err();
        assert!(err.contains("Missing or unreadable image asset"));

        let traversal_img = FlattenedOverlay {
            kind: FlattenedOverlayKind::Image,
            src: Some("/tmp/../etc/passwd".to_string()),
            ..sample_shape_overlay("bad-path", "rectangle")
        };
        let trav_err = prepare_composition_overlays(&[traversal_img], Some(&cache_dir)).unwrap_err();
        assert!(trav_err.contains("disallowed"));

        let _ = fs::remove_dir_all(&cache_dir);
    }

    #[test]
    fn test_rotated_shape_bounding_box_and_center() {
        let mut rect = sample_shape_overlay("rot-pos", "rectangle");
        rect.width = Some(100.0);
        rect.height = Some(40.0);
        rect.rotation = 35.0;
        let (bw, bh, rgba) = rasterize_shape_rgba(&rect).expect("pos rotation");
        // Bounding box must expand beyond 100x40 to avoid clipping
        assert!(bw > 100 || bh > 40);
        assert!(bh > 60);
        // Visual center pixel remains opaque
        let c_idx = (((bh as usize / 2) * (bw as usize)) + (bw as usize / 2)) * 4;
        assert!(rgba[c_idx + 3] > 200);

        let mut rect_neg = rect.clone();
        rect_neg.rotation = -45.0;
        let (nw, nh, n_rgba) = rasterize_shape_rgba(&rect_neg).expect("neg rotation");
        assert!(nw >= 90 && nh >= 90);
        let nc_idx = (((nh as usize / 2) * (nw as usize)) + (nw as usize / 2)) * 4;
        assert!(n_rgba[nc_idx + 3] > 200);
    }
}
