// Loupe Native Vision & Mask Store
//
// Modeled after Concat's `concat-vision` architecture:
// - 10 FPS analysis grid (`MASK_RATE = 10`, `REACH_MS = 250`)
// - 8-bit grayscale PNG masks stored in `<project>/.loupe/cache/masks/<fnv1a>-<subject>/<millis:09>.png`
// - `model` file per directory so switching models invalidates stale masks cleanly
// - Optional native ONNX Runtime (`vision-onnx` feature) with CoreML (Apple) / DirectML (Windows)
//   for RVM (Robust Video Matting with recurrent state), IS-Net (general object), and SlimSAM (point/box).

use serde::Serialize;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const MASK_RATE: u32 = 10;
pub const REACH_MS: u64 = 2500 / MASK_RATE as u64;

#[derive(Debug, Clone, Serialize)]
pub struct CachedMaskResponse {
    pub width: u32,
    pub height: u32,
    pub mask: Vec<u8>,
    pub model_id: String,
    pub millis: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct VisionModelStatus {
    pub native_onnx_compiled: bool,
    pub models_dir: String,
    pub rvm_installed: bool,
    pub isnet_installed: bool,
    pub slimsam_encoder_installed: bool,
    pub slimsam_decoder_installed: bool,
}

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

fn sanitize_subject(subject: &str) -> &'static str {
    match subject {
        "person" | "human" => "person",
        "object" | "onnx-sam" => "object",
        _ => "auto",
    }
}

pub fn mask_dir(project_dir: &Path, media_key: &str, subject: &str) -> PathBuf {
    project_dir
        .join(".loupe")
        .join("cache")
        .join("masks")
        .join(format!("{:016x}-{}", fnv1a_64(media_key.as_bytes()), sanitize_subject(subject)))
}

fn encode_gray_png(width: u32, height: u32, data: &[u8]) -> Result<Vec<u8>, String> {
    if data.len() != (width as usize).saturating_mul(height as usize) {
        return Err("mask buffer size mismatch".to_string());
    }
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Grayscale);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(data).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

fn decode_gray_png(bytes: &[u8]) -> Result<(u32, u32, Vec<u8>), String> {
    let decoder = png::Decoder::new(Cursor::new(bytes));
    let mut reader = decoder.read_info().map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).map_err(|e| e.to_string())?;
    buf.truncate(info.buffer_size());
    Ok((info.width, info.height, buf))
}

fn list_cached_times(dir: &Path) -> Vec<u64> {
    let mut times: Vec<u64> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name();
            let s = name.to_str()?;
            s.strip_suffix(".png")?.parse::<u64>().ok()
        })
        .collect();
    times.sort_unstable();
    times.dedup();
    times
}

pub fn get_cached_mask(
    project_dir: &Path,
    media_key: &str,
    time_ms: u64,
    subject: &str,
) -> Result<Option<CachedMaskResponse>, String> {
    let dir = mask_dir(project_dir, media_key, subject);
    if !dir.is_dir() {
        return Ok(None);
    }
    let model_id = fs::read_to_string(dir.join("model"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "unknown".to_string());

    let times = list_cached_times(&dir);
    if times.is_empty() {
        return Ok(None);
    }
    let nearest = match times.binary_search(&time_ms) {
        Ok(i) => times[i],
        Err(i) => {
            let prev = i.checked_sub(1).map(|p| times[p]);
            let next = times.get(i).copied();
            match (prev, next) {
                (Some(a), Some(b)) => {
                    if time_ms.saturating_sub(a) <= b.saturating_sub(time_ms) {
                        a
                    } else {
                        b
                    }
                }
                (Some(a), None) => a,
                (None, Some(b)) => b,
                (None, None) => return Ok(None),
            }
        }
    };

    if nearest.abs_diff(time_ms) > REACH_MS {
        return Ok(None);
    }

    let png_path = dir.join(format!("{nearest:09}.png"));
    let bytes = fs::read(&png_path).map_err(|e| e.to_string())?;
    let (width, height, mask) = decode_gray_png(&bytes)?;
    Ok(Some(CachedMaskResponse {
        width,
        height,
        mask,
        model_id,
        millis: nearest,
    }))
}

pub fn save_cached_mask(
    project_dir: &Path,
    media_key: &str,
    time_ms: u64,
    subject: &str,
    model_id: &str,
    width: u32,
    height: u32,
    mask: &[u8],
) -> Result<(), String> {
    let dir = mask_dir(project_dir, media_key, subject);
    let model_file = dir.join("model");
    if let Ok(existing_model) = fs::read_to_string(&model_file) {
        if existing_model.trim() != model_id {
            let _ = fs::remove_dir_all(&dir);
        }
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if !model_file.exists() {
        fs::write(&model_file, model_id).map_err(|e| e.to_string())?;
    }
    let png_bytes = encode_gray_png(width, height, mask)?;
    let target = dir.join(format!("{time_ms:09}.png"));
    let tmp = dir.join(format!(".{time_ms:09}.png.tmp"));
    fs::write(&tmp, &png_bytes).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &target).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn clear_mask_cache(project_dir: &Path, media_key: &str) -> Result<(), String> {
    for subj in ["auto", "person", "object"] {
        let dir = mask_dir(project_dir, media_key, subj);
        if dir.exists() {
            fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

pub fn model_status(models_dir: &Path) -> VisionModelStatus {
    VisionModelStatus {
        native_onnx_compiled: cfg!(feature = "vision-onnx"),
        models_dir: models_dir.to_string_lossy().to_string(),
        rvm_installed: models_dir.join("rvm-mobilenetv3.onnx").is_file(),
        isnet_installed: models_dir.join("isnet-general-use.onnx").is_file(),
        slimsam_encoder_installed: models_dir.join("slimsam-77-encoder.onnx").is_file(),
        slimsam_decoder_installed: models_dir.join("slimsam-77-decoder.onnx").is_file(),
    }
}

#[cfg(feature = "vision-onnx")]
mod native_onnx {
    use super::*;
    use ort::session::Session;
    use ort::value::Tensor;
    use std::sync::OnceLock;

    const PERSON_EDGE: u32 = 512;

    struct RvmRunner {
        session: Session,
        r1: Option<(Vec<usize>, Vec<f32>)>,
        r2: Option<(Vec<usize>, Vec<f32>)>,
        r3: Option<(Vec<usize>, Vec<f32>)>,
        r4: Option<(Vec<usize>, Vec<f32>)>,
    }

    static RVM_STATE: OnceLock<Mutex<Option<RvmRunner>>> = OnceLock::new();

    fn build_session(path: &Path) -> Result<Session, String> {
        let providers = {
            #[cfg(target_vendor = "apple")]
            {
                vec![ort::ep::CoreML::default().build(), ort::ep::CPU::default().build()]
            }
            #[cfg(target_os = "windows")]
            {
                vec![ort::ep::DirectML::default().build(), ort::ep::CPU::default().build()]
            }
            #[cfg(not(any(target_vendor = "apple", target_os = "windows")))]
            {
                vec![ort::ep::CPU::default().build()]
            }
        };
        Session::builder()
            .map_err(|e| e.to_string())?
            .with_execution_providers(providers)
            .map_err(|e| e.to_string())?
            .commit_from_file(path)
            .map_err(|e| e.to_string())
    }

    pub fn run_rvm_frame(
        models_dir: &Path,
        rgba: &[u8],
        src_w: u32,
        src_h: u32,
        reset_state: bool,
    ) -> Result<(u32, u32, Vec<u8>), String> {
        let model_path = models_dir.join("rvm-mobilenetv3.onnx");
        if !model_path.is_file() {
            return Err("rvm-mobilenetv3.onnx not installed".to_string());
        }
        let mutex = RVM_STATE.get_or_init(|| Mutex::new(None));
        let mut guard = mutex.lock().map_err(|_| "RVM lock poisoned".to_string())?;
        if guard.is_none() {
            let session = build_session(&model_path)?;
            *guard = Some(RvmRunner {
                session,
                r1: None,
                r2: None,
                r3: None,
                r4: None,
            });
        }
        let runner = guard.as_mut().unwrap();
        if reset_state {
            runner.r1 = None;
            runner.r2 = None;
            runner.r3 = None;
            runner.r4 = None;
        }

        let scale = f64::from(PERSON_EDGE) / f64::from(src_w.max(src_h).max(1));
        let round16 = |edge: f64| (((edge * scale) / 16.0).round() as u32 * 16).max(64);
        let tw = round16(f64::from(src_w));
        let th = round16(f64::from(src_h));

        let mut planes = vec![0f32; 3 * (tw as usize) * (th as usize)];
        for c in 0..3 {
            for y in 0..th as usize {
                let sy = (y * src_h as usize / th as usize).min(src_h as usize - 1);
                for x in 0..tw as usize {
                    let sx = (x * src_w as usize / tw as usize).min(src_w as usize - 1);
                    planes[(c * th as usize + y) * tw as usize + x] =
                        f32::from(rgba[(sy * src_w as usize + sx) * 4 + c]) / 255.0;
                }
            }
        }

        let empty_state = || (vec![1usize, 1, 1, 1], vec![0.0f32]);
        let (r1d, r1v) = runner.r1.clone().unwrap_or_else(empty_state);
        let (r2d, r2v) = runner.r2.clone().unwrap_or_else(empty_state);
        let (r3d, r3v) = runner.r3.clone().unwrap_or_else(empty_state);
        let (r4d, r4v) = runner.r4.clone().unwrap_or_else(empty_state);

        let inputs = ort::inputs![
            "src" => Tensor::from_array(([1usize, 3, th as usize, tw as usize], planes)).map_err(|e| e.to_string())?,
            "r1i" => Tensor::from_array((r1d, r1v)).map_err(|e| e.to_string())?,
            "r2i" => Tensor::from_array((r2d, r2v)).map_err(|e| e.to_string())?,
            "r3i" => Tensor::from_array((r3d, r3v)).map_err(|e| e.to_string())?,
            "r4i" => Tensor::from_array((r4d, r4v)).map_err(|e| e.to_string())?,
            "downsample_ratio" => Tensor::from_array(([1usize], vec![1.0f32])).map_err(|e| e.to_string())?,
        ];

        let outputs = runner.session.run(inputs).map_err(|e| e.to_string())?;
        let (_, pha_data) = outputs["pha"].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
        let mask: Vec<u8> = pha_data
            .iter()
            .take((tw * th) as usize)
            .map(|&p| (p.clamp(0.0, 1.0) * 255.0 + 0.5) as u8)
            .collect();

        let extract_state = |key: &str| -> Option<(Vec<usize>, Vec<f32>)> {
            let (shape, data) = outputs[key].try_extract_tensor::<f32>().ok()?;
            Some((shape.iter().map(|&d| d as usize).collect(), data.to_vec()))
        };
        runner.r1 = extract_state("r1o");
        runner.r2 = extract_state("r2o");
        runner.r3 = extract_state("r3o");
        runner.r4 = extract_state("r4o");

        Ok((tw, th, mask))
    }
}

pub fn segment_frame_native(
    project_dir: &Path,
    models_dir: &Path,
    media_key: &str,
    time_ms: u64,
    subject: &str,
    rgba: &[u8],
    width: u32,
    height: u32,
    reset_state: bool,
) -> Result<CachedMaskResponse, String> {
    if let Some(cached) = get_cached_mask(project_dir, media_key, time_ms, subject)? {
        return Ok(cached);
    }

    #[cfg(feature = "vision-onnx")]
    {
        let _ = models_dir;
        let (mw, mh, mask) = native_onnx::run_rvm_frame(models_dir, rgba, width, height, reset_state)?;
        let model_id = "rvm-mobilenetv3";
        save_cached_mask(project_dir, media_key, time_ms, subject, model_id, mw, mh, &mask)?;
        return Ok(CachedMaskResponse {
            width: mw,
            height: mh,
            mask,
            model_id: model_id.to_string(),
            millis: time_ms,
        });
    }

    #[cfg(not(feature = "vision-onnx"))]
    {
        let _ = (models_dir, rgba, width, height, reset_state);
        Err("Native ONNX feature (vision-onnx) is not enabled in this build".to_string())
    }
}
