use ai_editor_engine::op::OperationEntry;
use ai_editor_engine::prompt::PromptBuilder;
use ai_editor_engine::timeline::Timeline;
use ai_editor_media::{
    extract_audio_waveform, extract_video_frame_jpeg, generate_filmstrip_thumbnails as gen_filmstrip,
    generate_proxy_media as gen_proxy, probe_file, AssetRegistry, ExportSettings,
    MediaAsset, MediaMetadata, NleTimeline, ProxyOptions,
};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;
use tauri::Manager;

mod pty_manager;
mod vision;

static REGISTRY: Mutex<Option<AssetRegistry>> = Mutex::new(None);
static LOUPE_FS_MUTEX: OnceLock<Mutex<()>> = OnceLock::new();
static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn loupe_fs_lock() -> std::sync::MutexGuard<'static, ()> {
    LOUPE_FS_MUTEX
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn unique_tmp_path(target: &Path) -> PathBuf {
    let parent = target.parent().unwrap_or_else(|| Path::new("."));
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("artifact");
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    parent.join(format!(".{file_name}.tmp.{pid}.{seq}"))
}

fn write_atomic_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp_path = unique_tmp_path(target);
    let write_res = (|| -> Result<(), String> {
        let mut file = fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
        file.write_all(bytes).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    if let Err(err) = fs::rename(&tmp_path, target) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err.to_string());
    }
    Ok(())
}

fn copy_atomic_file(src: &Path, target: &Path) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp_path = unique_tmp_path(target);
    if let Err(err) = fs::copy(src, &tmp_path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err.to_string());
    }
    if let Err(err) = fs::rename(&tmp_path, target) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err.to_string());
    }
    Ok(())
}

fn merge_json_objects(base: &mut serde_json::Map<String, Value>, patch: &serde_json::Map<String, Value>) {
    for (k, v) in patch {
        match (base.get_mut(k), v) {
            (Some(Value::Object(base_obj)), Value::Object(patch_obj)) => {
                merge_json_objects(base_obj, patch_obj);
            }
            _ => {
                base.insert(k.clone(), v.clone());
            }
        }
    }
}

fn get_registry_path() -> PathBuf {
    let mut dir = get_app_storage_dir();
    dir.push("registry.json");
    dir
}

fn with_registry<F, R>(f: F) -> Result<R, String>
where
    F: FnOnce(&mut AssetRegistry) -> Result<R, String>,
{
    let mut guard = REGISTRY.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        let registry = AssetRegistry::load_from_file(get_registry_path()).unwrap_or_default();
        *guard = Some(registry);
    }
    let registry = guard.as_mut().unwrap();
    let res = f(registry)?;
    let _ = registry.save_to_file(get_registry_path());
    Ok(res)
}

#[tauri::command]
fn vision_model_status() -> vision::VisionModelStatus {
    let models_dir = get_app_storage_dir().join("models");
    vision::model_status(&models_dir)
}

#[tauri::command]
fn vision_get_cached_mask(
    project_dir: String,
    media_key: String,
    time_ms: u64,
    subject: String,
) -> Result<Option<vision::CachedMaskResponse>, String> {
    vision::get_cached_mask(Path::new(&project_dir), &media_key, time_ms, &subject)
}

#[tauri::command]
fn vision_save_cached_mask(
    project_dir: String,
    media_key: String,
    time_ms: u64,
    subject: String,
    model_id: String,
    width: u32,
    height: u32,
    mask: Vec<u8>,
) -> Result<(), String> {
    vision::save_cached_mask(
        Path::new(&project_dir),
        &media_key,
        time_ms,
        &subject,
        &model_id,
        width,
        height,
        &mask,
    )
}

#[tauri::command]
fn vision_segment_frame(
    project_dir: String,
    media_key: String,
    time_ms: u64,
    subject: String,
    rgba: Vec<u8>,
    width: u32,
    height: u32,
    reset_state: Option<bool>,
) -> Result<vision::CachedMaskResponse, String> {
    let models_dir = get_app_storage_dir().join("models");
    vision::segment_frame_native(
        Path::new(&project_dir),
        &models_dir,
        &media_key,
        time_ms,
        &subject,
        &rgba,
        width,
        height,
        reset_state.unwrap_or(false),
    )
}

#[tauri::command]
fn vision_clear_mask_cache(project_dir: String, media_key: String) -> Result<(), String> {
    vision::clear_mask_cache(Path::new(&project_dir), &media_key)
}

#[tauri::command]
fn probe_media_file(file_path: String) -> Result<MediaMetadata, String> {
    probe_file(&file_path)
}

#[tauri::command]
fn run_media_qc(
    file_path: String,
    target_lufs: Option<f64>,
) -> Result<ai_editor_media::MediaQcReport, String> {
    ai_editor_media::run_media_qc(&file_path, target_lufs)
}

#[tauri::command]
fn transcribe_media_file(
    file_path: String,
    language: Option<String>,
) -> Result<ai_editor_media::TranscriptResult, String> {
    ai_editor_media::transcribe_media_file(&file_path, language.as_deref())
}

#[tauri::command]
fn build_ass_subtitles(
    cues: Vec<ai_editor_media::CaptionCue>,
    style: String,
    width: u32,
    height: u32,
) -> String {
    ai_editor_media::build_ass_subtitles(&cues, &style, width, height)
}

#[tauri::command]
fn get_caption_ai_tools() -> Vec<ai_editor_engine::captions::CaptionAiToolSpec> {
    ai_editor_engine::captions::caption_ai_tool_catalog()
}

#[tauri::command]
fn dispatch_caption_ai_tool(
    call: ai_editor_engine::captions::CaptionAiToolCall,
) -> (String, serde_json::Value) {
    let (op_name, args) = ai_editor_engine::captions::execute_caption_ai_tool(call);
    (op_name.to_string(), args)
}

#[tauri::command]
fn register_media_asset(
    file_path: String,
    custom_name: Option<String>,
) -> Result<MediaAsset, String> {
    let metadata = probe_file(&file_path)?;
    let path = PathBuf::from(&file_path);
    let name = custom_name.unwrap_or_else(|| {
        path.file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "asset".to_string())
    });

    let kind = if metadata.has_video {
        "video".to_string()
    } else if metadata.has_audio {
        "audio".to_string()
    } else {
        "image".to_string()
    };

    let id = format!(
        "asset_{}_{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis(),
        &name[..name.len().min(8)]
    );

    let thumbnail_path = if metadata.has_video {
        ai_editor_media::generate_poster_thumbnail(&file_path).ok()
    } else {
        None
    };

    let asset = MediaAsset {
        id: id.clone(),
        name,
        file_path,
        kind,
        metadata,
        created_at: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs(),
        offline: false,
        thumbnail_path,
        proxy_path: None,
    };

    let saved_asset = asset.clone();
    with_registry(|reg| {
        reg.register(asset);
        Ok(())
    })?;

    Ok(saved_asset)
}

#[tauri::command]
fn list_media_assets() -> Result<Vec<MediaAsset>, String> {
    with_registry(|reg| {
        reg.verify_file_presence();
        Ok(reg.list().into_iter().cloned().collect())
    })
}

#[tauri::command]
fn remove_media_asset(asset_id: String) -> Result<bool, String> {
    with_registry(|reg| Ok(reg.remove(&asset_id).is_some()))
}

#[tauri::command]
fn extract_audio_to_mp3(file_path: String) -> Result<String, String> {
    ai_editor_media::extract_audio_to_mp3(&file_path)
}

#[tauri::command]
fn extract_media_waveform(file_path: String, points_per_second: Option<u32>) -> Result<Vec<f32>, String> {
    extract_audio_waveform(&file_path, points_per_second)
}

#[tauri::command]
fn extract_video_thumbnail(
    file_path: String,
    timestamp: f64,
    width: Option<u32>,
    height: Option<u32>,
) -> Result<Vec<u8>, String> {
    extract_video_frame_jpeg(&file_path, timestamp, width, height)
}

#[tauri::command]
fn generate_filmstrip_thumbnails(
    file_path: String,
    count: u32,
    width: u32,
    height: u32,
) -> Result<Vec<String>, String> {
    gen_filmstrip(&file_path, count, width, height)
}

#[tauri::command]
fn generate_proxy_media(file_path: String, target_height: Option<u32>) -> Result<String, String> {
    let opts = target_height.map(|h| ProxyOptions {
        target_height: h,
        target_fps: 30,
        video_bitrate_kbps: 2500,
    });
    gen_proxy(&file_path, opts)
}

/// Forwards FFmpeg progress to the webview as `export-progress` events.
fn export_progress_emitter(app: tauri::AppHandle) -> ai_editor_media::ProgressFn {
    std::sync::Arc::new(move |progress: ai_editor_media::ExportProgress| {
        if let Err(e) = app.emit("export-progress", progress) {
            log::warn!("Failed to emit export progress: {}", e);
        }
    })
}

/// Runs a blocking FFmpeg job off the UI thread.
async fn run_export_task<F>(task: F) -> Result<String, String>
where
    F: FnOnce() -> Result<String, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|e| format!("Export task failed: {}", e))?
}

fn parse_timeline(timeline_data: Value) -> Result<NleTimeline, String> {
    serde_json::from_value(timeline_data).map_err(|e| format!("Invalid timeline format: {}", e))
}

#[tauri::command]
async fn render_and_export_timeline(
    app: tauri::AppHandle,
    timeline_data: Value,
    settings: ExportSettings,
    job_id: Option<String>,
) -> Result<String, String> {
    let timeline = parse_timeline(timeline_data)?;
    let id = job_id.unwrap_or_else(ai_editor_media::generate_export_job_id);
    let emit = export_progress_emitter(app);
    run_export_task(move || {
        ai_editor_media::render_timeline_job_with_progress(&id, &timeline, &settings, Some(emit))
    })
    .await
}

#[tauri::command]
fn get_ffmpeg_runtime_info() -> Result<Value, String> {
    let status = ai_editor_media::get_ffmpeg_runtime_status();
    serde_json::to_value(status).map_err(|e| e.to_string())
}

#[tauri::command]
fn cancel_timeline_export() -> Result<bool, String> {
    ai_editor_media::request_export_cancel();
    Ok(true)
}

#[tauri::command]
async fn start_export_job(
    app: tauri::AppHandle,
    job_id: Option<String>,
    timeline_data: Value,
    settings: ExportSettings,
) -> Result<String, String> {
    render_and_export_timeline(app, timeline_data, settings, job_id).await
}

#[tauri::command]
fn cancel_export_job(job_id: String) -> Result<bool, String> {
    Ok(ai_editor_media::cancel_export_job(&job_id))
}

#[tauri::command]
fn get_export_job_status(job_id: String) -> Result<Value, String> {
    let status = ai_editor_media::get_export_job_status(&job_id);
    serde_json::to_value(status).map_err(|e| e.to_string())
}

#[tauri::command]
fn validate_exported_video(
    output_path: String,
    expected_duration: f64,
    expect_video: bool,
    expect_audio: bool,
) -> Result<Value, String> {
    let res = ai_editor_media::validate_exported_output(
        &output_path,
        expected_duration,
        expect_video,
        expect_audio,
    );
    serde_json::to_value(res).map_err(|e| e.to_string())
}

fn get_app_storage_dir() -> PathBuf {
    let mut dir = ai_editor_media::get_app_data_dir();
    dir.push("projects");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn resolve_project_root_dir(custom_dir: Option<String>) -> PathBuf {
    if let Some(custom) = custom_dir {
        let expanded = if custom.starts_with("~/") {
            let home = std::env::var("HOME")
                .or_else(|_| std::env::var("USERPROFILE"))
                .unwrap_or_else(|_| ".".to_string());
            PathBuf::from(home).join(&custom[2..])
        } else {
            PathBuf::from(custom)
        };
        let _ = fs::create_dir_all(&expanded);
        expanded
    } else {
        get_app_storage_dir()
    }
}

fn resolve_loupe_bundle_dir(project_id: &str, custom_dir: Option<String>) -> PathBuf {
    let safe_id: String = project_id
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let dir = resolve_project_root_dir(custom_dir);
    let exact = dir.join(format!("{}.loupe", project_id));
    if exact.exists() || safe_id == project_id {
        exact
    } else {
        dir.join(format!("{}.loupe", safe_id))
    }
}

fn resolve_loupe_subpath(bundle_dir: &PathBuf, rel_path: &str) -> Result<PathBuf, String> {
    let clean = rel_path.trim_start_matches('/');
    if clean.is_empty() || clean.contains("..") {
        return Err(format!("Invalid relative bundle path: {}", rel_path));
    }
    Ok(bundle_dir.join(clean))
}

#[tauri::command]
fn save_project_to_disk(
    project_id: String,
    data: Value,
    custom_dir: Option<String>,
    directories: Option<Vec<String>>,
    files: Option<std::collections::HashMap<String, String>>,
) -> Result<String, String> {
    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    fs::create_dir_all(&bundle_dir).map_err(|e| e.to_string())?;

    if let Some(dirs) = directories {
        for sub in dirs {
            let clean = sub.trim_start_matches('/');
            if !clean.is_empty() && !clean.contains("..") {
                fs::create_dir_all(bundle_dir.join(clean)).map_err(|e| e.to_string())?;
            }
        }
    }

    // Every file is written to a unique temp file and renamed into place, so the
    // editor's timeline.tsx poll and external agents never read a half-written file.
    let content = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_atomic_bytes(&bundle_dir.join("project.json"), content.as_bytes())?;

    if let Some(file_map) = files {
        for (rel_path, body) in file_map {
            let clean = rel_path.trim_start_matches('/');
            if clean.is_empty() || clean.contains("..") || clean == "project.json" {
                continue;
            }
            write_atomic_bytes(&bundle_dir.join(clean), body.as_bytes())?;
        }
    }

    // Write rolling revision snapshot (keep latest 20)
    let revs_dir = bundle_dir.join(".revs");
    fs::create_dir_all(&revs_dir).map_err(|e| e.to_string())?;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    write_atomic_bytes(&revs_dir.join(format!("rev-{}.json", ts)), content.as_bytes())?;
    if let Ok(entries) = fs::read_dir(&revs_dir) {
        let mut rev_files: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|ext| ext == "json"))
            .collect();
        rev_files.sort();
        if rev_files.len() > 20 {
            for old in &rev_files[..rev_files.len() - 20] {
                let _ = fs::remove_file(old);
            }
        }
    }

    Ok(bundle_dir.to_string_lossy().to_string())
}

#[tauri::command]
fn load_project_from_disk(project_id: String, custom_dir: Option<String>) -> Result<Value, String> {
    let dir = resolve_project_root_dir(custom_dir);
    let bundle_json = dir.join(format!("{}.loupe", project_id)).join("project.json");
    let legacy_json = dir.join(format!("{}.json", project_id));
    let path = if bundle_json.exists() {
        bundle_json
    } else if legacy_json.exists() {
        legacy_json
    } else {
        return Err("Project bundle not found".to_string());
    };
    let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let data: Value = serde_json::from_str(&content).map_err(|e| e.to_string())?;
    Ok(data)
}

#[tauri::command]
fn delete_project_from_disk(project_id: String, custom_dir: Option<String>) -> Result<bool, String> {
    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir.clone());
    let mut removed = false;
    if bundle_dir.is_dir() {
        fs::remove_dir_all(&bundle_dir).map_err(|e| e.to_string())?;
        removed = true;
    }
    let dir = resolve_project_root_dir(custom_dir);
    let legacy_json = dir.join(format!("{}.json", project_id));
    if legacy_json.is_file() {
        fs::remove_file(&legacy_json).map_err(|e| e.to_string())?;
        removed = true;
    }
    Ok(removed)
}

#[tauri::command]
fn pick_directory(default_path: Option<String>) -> Result<Option<String>, String> {
    #[cfg(target_os = "macos")]
    {
        let script = if let Some(ref def) = default_path {
            let expanded = if def.starts_with("~/") {
                let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
                format!("{}/{}", home, &def[2..])
            } else {
                def.clone()
            };
            if PathBuf::from(&expanded).is_dir() {
                format!(
                    "POSIX path of (choose folder with prompt \"Choose project save folder\" default location (POSIX file \"{}\"))",
                    expanded.replace('"', "\\\"")
                )
            } else {
                "POSIX path of (choose folder with prompt \"Choose project save folder\")".to_string()
            }
        } else {
            "POSIX path of (choose folder with prompt \"Choose project save folder\")".to_string()
        };
        let output = std::process::Command::new("osascript")
            .arg("-e")
            .arg(&script)
            .output()
            .map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Ok(None);
        }
        let path = String::from_utf8_lossy(&output.stdout).trim().trim_end_matches('/').to_string();
        return Ok(if path.is_empty() { None } else { Some(path) });
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = default_path;
        Ok(None)
    }
}

#[tauri::command]
fn list_saved_projects(custom_dir: Option<String>) -> Result<Value, String> {
    let mut dirs = Vec::new();
    let mut seen_dirs = std::collections::HashSet::new();
    let mut push_dir = |d: PathBuf| {
        if seen_dirs.insert(d.clone()) {
            dirs.push(d);
        }
    };

    if let Some(ref c) = custom_dir {
        push_dir(resolve_project_root_dir(Some(c.clone())));
    }
    push_dir(get_app_storage_dir());
    for preset in [
        "~/.loupe/projects",
        "~/Movies/Loupe",
        "~/Documents/Loupe",
        "~/Desktop/Loupe",
        "~/.ai-editor/projects",
        "~/Movies/Projects",
        "~/Documents/Projects",
        "~/Desktop/Projects",
        "~/Movies",
        "~/Documents",
        "~/Desktop",
        "~/Downloads",
    ] {
        let p = resolve_project_root_dir(Some(preset.to_string()));
        if p.is_dir() {
            push_dir(p);
        }
    }

    let mut list = Vec::new();
    let mut seen_ids = std::collections::HashSet::new();
    for dir in dirs {
        if let Ok(entries) = fs::read_dir(dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() && path.extension().is_some_and(|ext| ext == "loupe") {
                    let project_json = path.join("project.json");
                    if let Ok(content) = fs::read_to_string(&project_json) {
                        if let Ok(mut val) = serde_json::from_str::<Value>(&content) {
                            let id = val.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                            if id.is_empty() || seen_ids.insert(id) {
                                if let Some(obj) = val.as_object_mut() {
                                    obj.insert(
                                        "location".to_string(),
                                        Value::String(path.to_string_lossy().to_string()),
                                    );
                                }
                                list.push(val);
                            }
                        }
                    }
                } else if path.extension().is_some_and(|ext| ext == "json") {
                    if let Ok(content) = fs::read_to_string(&path) {
                        if let Ok(val) = serde_json::from_str::<Value>(&content) {
                            let id = val.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                            if id.is_empty() || seen_ids.insert(id) {
                                list.push(val);
                            }
                        }
                    }
                }
            }
        }
    }
    Ok(Value::Array(list))
}

#[tauri::command]
fn resolve_loupe_bundle_path(project_id: String, custom_dir: Option<String>) -> Result<String, String> {
    Ok(resolve_loupe_bundle_dir(&project_id, custom_dir)
        .to_string_lossy()
        .to_string())
}

#[tauri::command]
fn read_loupe_bundle(project_id: String, custom_dir: Option<String>) -> Result<Value, String> {
    // Same resolution as every write command, so reads see what was written.
    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    if !bundle_dir.exists() {
        return Err(format!("Bundle '{}' does not exist", bundle_dir.display()));
    }
    let read_opt = |rel: &str| fs::read_to_string(bundle_dir.join(rel)).ok();
    let list_dir = |rel: &str| -> Vec<String> {
        fs::read_dir(bundle_dir.join(rel))
            .ok()
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .collect()
    };

    Ok(serde_json::json!({
        "bundlePath": bundle_dir.to_string_lossy().to_string(),
        "projectJson": read_opt("project.json"),
        "timelineTsx": read_opt("timeline.tsx"),
        "timelineDts": read_opt("timeline.d.ts"),
        "agentsMd": read_opt("AGENTS.md"),
        "mediaFiles": list_dir("media"),
        "proxyFiles": list_dir("proxies"),
        "lookFiles": list_dir("look"),
        "cacheMeta": list_dir("cache/meta"),
        "cacheAudio": list_dir("cache/audio"),
        "cacheMattes": list_dir("cache/mattes"),
        "cacheWaveforms": list_dir("cache/waveforms"),
        "cacheThumbnails": list_dir("cache/thumbnails"),
        "cacheTranscripts": list_dir("cache/transcripts"),
        "cacheAttachments": list_dir("cache/attachments"),
        "agentChats": list_dir("agent/chats"),
        "contextFiles": list_dir(".context"),
        "scratchFiles": list_dir(".scratch"),
        "revisions": list_dir(".revs"),
    }))
}

#[tauri::command]
async fn export_start(
    app: tauri::AppHandle,
    config: ai_editor_media::StreamExportConfig,
) -> Result<String, String> {
    let emit = export_progress_emitter(app);
    run_export_task(move || ai_editor_media::start_stream_export_with_progress(&config, Some(emit)))
        .await
}

#[tauri::command]
async fn export_push_frame(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let session_id = request
        .headers()
        .get("x-session-id")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Missing x-session-id header".to_string())?
        .to_string();

    // The IPC body is borrowed from the invoke message, so copy it once into a pooled frame
    // buffer (recycled by the FFmpeg writer thread) instead of allocating a fresh clone.
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(data) => {
            ai_editor_media::take_stream_frame_buffer(&session_id, data)?
        }
        tauri::ipc::InvokeBody::Json(_) => {
            return Err("export_push_frame requires a raw binary body".to_string());
        }
    };

    tauri::async_runtime::spawn_blocking(move || {
        ai_editor_media::push_stream_frame_owned(&session_id, bytes)
    })
    .await
    .map_err(|e| format!("export_push_frame task failed: {}", e))?
}

#[tauri::command]
async fn export_finish(session_id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ai_editor_media::finish_stream_export(&session_id))
        .await
        .map_err(|e| format!("export_finish task failed: {}", e))?
}

#[tauri::command]
async fn export_cancel(session_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || ai_editor_media::cancel_stream_export(&session_id))
        .await
        .map_err(|e| format!("export_cancel task failed: {}", e))?
}

#[tauri::command]
async fn export_audio_only(
    app: tauri::AppHandle,
    output_path: String,
    format: String,
    duration_sec: f64,
    audio_bitrate_kbps: u32,
    audio_clips: Vec<ai_editor_media::StreamAudioClip>,
    job_id: Option<String>,
) -> Result<String, String> {
    let id = job_id.unwrap_or_else(ai_editor_media::generate_export_job_id);
    let emit = export_progress_emitter(app);
    run_export_task(move || {
        ai_editor_media::export_audio_only_job(
            &id,
            &output_path,
            &format,
            duration_sec,
            audio_bitrate_kbps,
            &audio_clips,
            Some(emit),
        )
    })
    .await
}

#[tauri::command]
fn save_exported_bytes(output_path: String, bytes: Vec<u8>) -> Result<String, String> {
    let trimmed = output_path.trim();
    if trimmed.is_empty() {
        return Err("Export path cannot be empty".to_string());
    }
    let target = if let Some(rest) = trimmed.strip_prefix("~/").or_else(|| trimmed.strip_prefix("~\\")) {
        if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
            PathBuf::from(home).join(rest)
        } else {
            PathBuf::from(trimmed)
        }
    } else {
        PathBuf::from(trimmed)
    };
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create export folder '{}': {}", parent.display(), e))?;
        }
    }
    write_atomic_bytes(&target, &bytes)?;
    Ok(target.to_string_lossy().to_string())
}

fn decode_header_component(val: &str) -> String {
    let bytes = val.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(b) = u8::from_str_radix(hex, 16) {
                    out.push(b);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[tauri::command]
fn write_loupe_file_raw(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let headers = request.headers();
    let header_str = |name: &str| -> Option<String> {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(decode_header_component)
    };
    let project_id = header_str("x-project-id").ok_or("Missing x-project-id header")?;
    let rel_path = header_str("x-rel-path").ok_or("Missing x-rel-path header")?;
    let custom_dir = header_str("x-custom-dir").filter(|s| !s.is_empty());
    let append = header_str("x-append").as_deref() == Some("1");

    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(b) => b.as_slice(),
        tauri::ipc::InvokeBody::Json(_) => {
            return Err("write_loupe_file_raw requires binary payload".to_string());
        }
    };

    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    let target = resolve_loupe_subpath(&bundle_dir, &rel_path)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {}", e))?;
    }

    if append {
        use std::io::Write;
        let mut file = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&target)
            .map_err(|e| format!("Failed to open {} for append: {}", target.display(), e))?;
        file.write_all(bytes)
            .map_err(|e| format!("Failed to append {}: {}", target.display(), e))?;
    } else {
        write_atomic_bytes(&target, bytes)?;
    }

    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn write_loupe_file(
    project_id: String,
    custom_dir: Option<String>,
    rel_path: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    let target = resolve_loupe_subpath(&bundle_dir, &rel_path)?;
    write_atomic_bytes(&target, &bytes)?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn write_loupe_text(
    project_id: String,
    custom_dir: Option<String>,
    rel_path: String,
    content: String,
) -> Result<String, String> {
    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    let target = resolve_loupe_subpath(&bundle_dir, &rel_path)?;
    write_atomic_bytes(&target, content.as_bytes())?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn merge_loupe_manifest(
    project_id: String,
    custom_dir: Option<String>,
    patch_json: String,
) -> Result<String, String> {
    let patch_val: Value = serde_json::from_str(&patch_json).map_err(|e| e.to_string())?;
    let patch_obj = patch_val
        .as_object()
        .ok_or_else(|| "Manifest patch must be a JSON object".to_string())?;

    let _guard = loupe_fs_lock();
    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    let target = resolve_loupe_subpath(&bundle_dir, "cache/manifest.json")?;

    let base_obj = if target.is_file() {
        let existing_raw = fs::read_to_string(&target).map_err(|e| e.to_string())?;
        match parse_manifest_object(&existing_raw) {
            Some(obj) => obj,
            None => {
                // Keep the unreadable file for the user instead of overwriting every entry.
                let backup = target.with_file_name(format!("manifest.corrupt-{}.json", now_millis()));
                fs::rename(&target, &backup).map_err(|e| e.to_string())?;
                eprintln!(
                    "[loupe-fs] cache/manifest.json was not valid JSON; moved it to {}",
                    backup.display()
                );
                serde_json::Map::new()
            }
        }
    } else {
        serde_json::Map::new()
    };

    let merged = apply_manifest_patch(base_obj, patch_obj);
    let serialized = serde_json::to_string_pretty(&Value::Object(merged)).map_err(|e| e.to_string())?;
    write_atomic_bytes(&target, format!("{serialized}\n").as_bytes())?;
    Ok(serialized)
}

fn now_millis() -> u128 {
    std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

/// Empty or whitespace text is an empty manifest; anything else must be a JSON object.
fn parse_manifest_object(raw: &str) -> Option<serde_json::Map<String, Value>> {
    if raw.trim().is_empty() {
        return Some(serde_json::Map::new());
    }
    serde_json::from_str::<Value>(raw)
        .ok()
        .and_then(|v| v.as_object().cloned())
}

/// Mirrors `applyManifestPatch` in loupe-cache-manifest.ts: deep-merge, derive
/// `status` of every patched asset from its merged jobs, then apply `remove`
/// (removing an asset also removes artifacts whose sourceId is that asset).
fn apply_manifest_patch(
    mut base: serde_json::Map<String, Value>,
    patch: &serde_json::Map<String, Value>,
) -> serde_json::Map<String, Value> {
    let mut mergeable = patch.clone();
    let remove = mergeable.remove("remove");
    merge_json_objects(&mut base, &mergeable);

    let patched_assets: Vec<String> = mergeable
        .get("assets")
        .and_then(|v| v.as_object())
        .map(|o| o.keys().cloned().collect())
        .unwrap_or_default();
    if let Some(Value::Object(assets)) = base.get_mut("assets") {
        for key in patched_assets {
            if let Some(Value::Object(entry)) = assets.get_mut(&key) {
                let status = derive_asset_status(entry.get("jobs"));
                entry.insert("status".to_string(), Value::String(status.to_string()));
            }
        }
    }

    let ids = |field: &str| -> Vec<String> {
        remove
            .as_ref()
            .and_then(|r| r.get(field))
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
            .unwrap_or_default()
    };
    let removed_assets = ids("assets");
    let removed_artifacts = ids("artifacts");
    if let Some(Value::Object(assets)) = base.get_mut("assets") {
        for key in &removed_assets {
            assets.remove(key);
        }
    }
    if let Some(Value::Object(artifacts)) = base.get_mut("artifacts") {
        for id in &removed_artifacts {
            artifacts.remove(id);
        }
        artifacts.retain(|_, a| {
            let source = a.get("sourceId").and_then(|s| s.as_str()).unwrap_or("");
            !removed_assets.iter().any(|k| k == source)
        });
    }
    base
}

fn derive_asset_status(jobs: Option<&Value>) -> &'static str {
    let values: Vec<&str> = jobs
        .and_then(|j| j.as_object())
        .map(|o| o.values().filter_map(|v| v.as_str()).collect())
        .unwrap_or_default();
    if values.contains(&"failed") {
        "error"
    } else if values.iter().any(|v| *v == "pending" || *v == "running") {
        "preparing"
    } else {
        "ready"
    }
}

fn fnv1a_64_update(mut hash: u64, bytes: &[u8]) -> u64 {
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

#[tauri::command]
fn compute_fast_file_fingerprint(file_path: String) -> Result<String, String> {
    let path = PathBuf::from(&file_path);
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    let size = meta.len();
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let mut file = fs::File::open(&path).map_err(|e| e.to_string())?;
    let chunk_size: usize = 4096;
    let mut head = vec![0u8; chunk_size.min(size as usize)];
    if !head.is_empty() {
        file.read_exact(&mut head).map_err(|e| e.to_string())?;
    }
    let tail_len = if size > chunk_size as u64 {
        chunk_size.min((size - chunk_size as u64) as usize)
    } else {
        0
    };
    let mut tail = vec![0u8; tail_len];
    if tail_len > 0 {
        file.seek(SeekFrom::End(-(tail_len as i64)))
            .map_err(|e| e.to_string())?;
        file.read_exact(&mut tail).map_err(|e| e.to_string())?;
    }

    let mut h1: u64 = 0xcbf29ce484222325;
    h1 = fnv1a_64_update(h1, &size.to_le_bytes());
    h1 = fnv1a_64_update(h1, &mtime_ms.to_le_bytes());
    h1 = fnv1a_64_update(h1, &head);
    h1 = fnv1a_64_update(h1, &tail);

    let mut h2: u64 = 0x84222325cbf29ce4;
    h2 = fnv1a_64_update(h2, &mtime_ms.to_le_bytes());
    h2 = fnv1a_64_update(h2, &size.to_le_bytes());
    h2 = fnv1a_64_update(h2, &tail);
    h2 = fnv1a_64_update(h2, &head);

    Ok(format!("{size}:{mtime_ms}:{h1:016x}{h2:016x}"))
}

#[tauri::command]
fn delete_loupe_cache_file(
    project_id: String,
    custom_dir: Option<String>,
    rel_path: String,
) -> Result<bool, String> {
    let normalized = rel_path.trim().replace('\\', "/");
    let normalized = normalized.trim_start_matches('/');
    if !is_deletable_cache_path(normalized) {
        return Err(format!(
            "Refusing to delete protected or non-cache path: {rel_path}"
        ));
    }

    let _guard = loupe_fs_lock();
    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    let target = resolve_loupe_subpath(&bundle_dir, normalized)?;
    // Per-asset cache folders (cache/mattes/<id>, cache/thumbnails/<id>, ...) are
    // removed whole; leaving them behind is what orphaned matte folders.
    if target.is_dir() {
        fs::remove_dir_all(&target).map_err(|e| e.to_string())?;
        return Ok(true);
    }
    if target.is_file() {
        fs::remove_file(&target).map_err(|e| e.to_string())?;
        return Ok(true);
    }
    Ok(false)
}

/// A path strictly inside cache/ or proxies/, never the manifest or attachments.
fn is_deletable_cache_path(normalized: &str) -> bool {
    let trimmed = normalized.trim_end_matches('/');
    let inside = |root: &str| {
        trimmed
            .strip_prefix(root)
            .is_some_and(|rest| rest.starts_with('/') && rest.len() > 1)
    };
    let protected = trimmed == "cache/manifest.json"
        || trimmed == "cache/attachments"
        || trimmed.starts_with("cache/attachments/");
    (inside("cache") || inside("proxies")) && !protected
}

#[tauri::command]
fn delete_loupe_media_file(
    project_id: String,
    custom_dir: Option<String>,
    rel_path: String,
) -> Result<bool, String> {
    let normalized = rel_path.trim().replace('\\', "/");
    let normalized = normalized.trim_start_matches('/');
    if !normalized.starts_with("media/") || normalized == "media/" {
        return Err(format!(
            "Refusing to delete non-media path: {rel_path}"
        ));
    }

    let _guard = loupe_fs_lock();
    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    let target = resolve_loupe_subpath(&bundle_dir, normalized)?;
    if target.is_file() {
        fs::remove_file(&target).map_err(|e| e.to_string())?;
        return Ok(true);
    }
    Ok(false)
}

fn resolve_templates_root_dir() -> PathBuf {
    let mut dir = ai_editor_media::get_app_data_dir();
    dir.push("Templates");
    let _ = fs::create_dir_all(&dir);
    dir
}

#[tauri::command]
fn get_templates_library_dir() -> Result<String, String> {
    Ok(resolve_templates_root_dir().to_string_lossy().to_string())
}

#[tauri::command]
fn write_template_library_text(rel_path: String, content: String) -> Result<String, String> {
    let root = resolve_templates_root_dir();
    let target = resolve_loupe_subpath(&root, &rel_path)?;
    write_atomic_bytes(&target, content.as_bytes())?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn read_template_library_text(rel_path: String) -> Result<Option<String>, String> {
    let root = resolve_templates_root_dir();
    let target = resolve_loupe_subpath(&root, &rel_path)?;
    if !target.is_file() {
        return Ok(None);
    }
    let text = fs::read_to_string(&target).map_err(|e| e.to_string())?;
    Ok(Some(text))
}

#[tauri::command]
fn resolve_mcp_server_path(app: tauri::AppHandle) -> Result<Option<String>, String> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = res_dir.join("scripts").join("mcp-server.mjs");
        if candidate.is_file() {
            let raw = candidate.to_string_lossy().to_string();
            let clean = raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_string();
            return Ok(Some(clean));
        }
    }
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        roots.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            roots.push(parent.to_path_buf());
        }
    }
    for root in roots {
        let mut cur = Some(root.as_path());
        for _ in 0..8 {
            if let Some(dir) = cur {
                let candidate = dir.join("scripts").join("mcp-server.mjs");
                if candidate.is_file() {
                    return Ok(Some(candidate.to_string_lossy().to_string()));
                }
                let resources_candidate = dir.join("Resources").join("scripts").join("mcp-server.mjs");
                if resources_candidate.is_file() {
                    return Ok(Some(resources_candidate.to_string_lossy().to_string()));
                }
                cur = dir.parent();
            } else {
                break;
            }
        }
    }
    Ok(None)
}

#[tauri::command]
fn copy_file_to_loupe(
    project_id: String,
    custom_dir: Option<String>,
    source_path: String,
    rel_path: String,
) -> Result<String, String> {
    let src = PathBuf::from(&source_path);
    if !src.is_file() {
        return Err(format!("Source file does not exist: {}", source_path));
    }
    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    let target = resolve_loupe_subpath(&bundle_dir, &rel_path)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if src != target {
        copy_atomic_file(&src, &target)?;
    }
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn read_loupe_text(
    project_id: String,
    custom_dir: Option<String>,
    rel_path: String,
) -> Result<Option<String>, String> {
    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    let target = resolve_loupe_subpath(&bundle_dir, &rel_path)?;
    if !target.is_file() {
        return Ok(None);
    }
    fs::read_to_string(&target).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_loupe_dir(
    project_id: String,
    custom_dir: Option<String>,
    rel_dir: String,
) -> Result<Vec<String>, String> {
    let bundle_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    let target = resolve_loupe_subpath(&bundle_dir, &rel_dir)?;
    if !target.is_dir() {
        return Ok(Vec::new());
    }
    let mut entries = Vec::new();
    for entry in fs::read_dir(&target).map_err(|e| e.to_string())?.flatten() {
        if let Some(name) = entry.file_name().to_str() {
            entries.push(name.to_string());
        }
    }
    entries.sort();
    Ok(entries)
}

#[tauri::command]
fn get_system_prompt(timeline_json: Option<String>) -> Result<String, String> {
    let timeline: Timeline = if let Some(json_str) = timeline_json {
        serde_json::from_str(&json_str).map_err(|e| e.to_string())?
    } else {
        Timeline::default()
    };
    let prompt = PromptBuilder::new(&timeline).build();
    Ok(prompt)
}

#[tauri::command]
fn get_available_operations() -> Result<Value, String> {
    let mut ops = Vec::new();
    for op in OperationEntry::all() {
        let schema = (op.schema_fn)();
        ops.push(serde_json::json!({
            "name": op.name,
            "description": op.description,
            "example": op.example,
            "schema": schema,
        }));
    }
    Ok(serde_json::Value::Array(ops))
}

#[tauri::command]
fn execute_engine_operation(
    op_name: String,
    args: Value,
    timeline: Value,
) -> Result<Value, String> {
    let mut tl: Timeline = serde_json::from_value(timeline).map_err(|e| e.to_string())?;
    let entry = OperationEntry::find(&op_name)
        .ok_or_else(|| format!("Operation '{}' not found", op_name))?;

    (entry.validate_fn)(&tl, &args)?;
    let _inverse = (entry.apply_fn)(&mut tl, args)?;

    serde_json::to_value(&tl).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_runtime_capabilities() -> Result<Value, String> {
    let ffmpeg_path = ai_editor_media::find_ffmpeg_path();
    let ffprobe_path = ai_editor_media::probe::find_ffprobe_path();
    let home = std::env::var("HOME").ok();
    let has_whisper_weights = home
        .map(|h| {
            let loupe_dir = std::path::PathBuf::from(&h).join(".loupe").join("models");
            let legacy_dir = std::path::PathBuf::from(h).join(".filmcraft").join("models");
            [loupe_dir, legacy_dir].into_iter().any(|d| {
                d.exists() && std::fs::read_dir(d).map(|mut r| r.next().is_some()).unwrap_or(false)
            })
        })
        .unwrap_or(false);

    Ok(serde_json::json!({
        "ffmpegAvailable": ffmpeg_path.is_some(),
        "ffprobeAvailable": ffprobe_path.is_some(),
        "whisperCrateLinked": false,
        "whisperWeightsPresent": has_whisper_weights,
        "audioDspCrateLinked": true,
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH
    }))
}

#[tauri::command]
fn get_hardware_profile() -> Result<Value, String> {
    let cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1);
    let os = std::env::consts::OS;
    let arch = std::env::consts::ARCH;

    let total_mem_mb: Option<u64> = if os == "macos" {
        std::process::Command::new("sysctl")
            .args(["-n", "hw.memsize"])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .map(|bytes| bytes / (1024 * 1024))
    } else {
        None
    };

    let gpu_backend = if os == "macos" && arch == "aarch64" {
        "metal"
    } else {
        "none"
    };

    Ok(serde_json::json!({
        "os": os,
        "cpuArch": arch,
        "logicalCores": cores,
        "systemMemoryMb": total_mem_mb,
        "gpuBackend": gpu_backend,
        "gpuAvailable": gpu_backend != "none"
    }))
}

#[tauri::command]
fn analyze_audio_loudness_dsp(samples: Vec<f32>) -> Result<Value, String> {
    if samples.is_empty() {
        return Err("No audio samples provided for DSP analysis".to_string());
    }
    let mut sum_sq = 0.0_f64;
    let mut peak = 0.0_f32;
    for &s in &samples {
        let abs = s.abs();
        if abs > peak {
            peak = abs;
        }
        sum_sq += (s as f64) * (s as f64);
    }
    let rms = (sum_sq / (samples.len() as f64)).sqrt();
    let lufs_approx = if rms > 1e-9 {
        20.0 * rms.log10() - 0.691
    } else {
        -70.0
    };
    let peak_db = if peak > 1e-9 {
        20.0 * (peak as f64).log10()
    } else {
        -90.0
    };

    Ok(serde_json::json!({
        "integratedLufs": (lufs_approx * 100.0).round() / 100.0,
        "samplePeakDb": (peak_db * 100.0).round() / 100.0,
        "sampleCount": samples.len()
    }))
}

#[tauri::command]
fn transcribe_audio_whisper(_file_path: String) -> Result<Value, String> {
    Err("Whisper crate (filmcraft-speech) requires Rust 1.95; unavailable in current 1.90.0 runtime.".to_string())
}

#[tauri::command]
fn store_provider_credential(provider: String, api_key: String) -> Result<bool, String> {
    if provider.trim().is_empty() || api_key.trim().is_empty() {
        return Err("Provider and API key must be non-empty".to_string());
    }
    let account = format!("loupe_{}", provider.trim());
    #[cfg(target_os = "macos")]
    {
        let status = std::process::Command::new("security")
            .args([
                "add-generic-password",
                "-U",
                "-a",
                &account,
                "-s",
                "com.loupe.studio.ai",
                "-w",
                &api_key,
            ])
            .status()
            .map_err(|e| format!("Keychain error: {}", e))?;
        return Ok(status.success());
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = account;
        Err("OS keychain CLI integration is currently implemented for macOS Keychain; use session memory fallback.".to_string())
    }
}

#[tauri::command]
fn load_provider_credential(provider: String) -> Result<Option<String>, String> {
    let trimmed = provider.trim();
    #[cfg(target_os = "macos")]
    {
        let candidates = [
            (format!("loupe_{}", trimmed), "com.loupe.studio.ai"),
            (format!("filmcraft_{}", trimmed), "com.filmcraft.studio.ai"),
        ];
        for (account, service) in candidates {
            let output = std::process::Command::new("security")
                .args(["find-generic-password", "-a", &account, "-s", service, "-w"])
                .output()
                .map_err(|e| format!("Keychain read error: {}", e))?;
            if output.status.success() {
                let val = String::from_utf8_lossy(&output.stdout).trim().to_string();
                if !val.is_empty() {
                    return Ok(Some(val));
                }
            }
        }
        return Ok(None);
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = trimmed;
        Ok(None)
    }
}

#[tauri::command]
fn delete_provider_credential(provider: String) -> Result<bool, String> {
    let trimmed = provider.trim();
    #[cfg(target_os = "macos")]
    {
        let mut deleted = false;
        let candidates = [
            (format!("loupe_{}", trimmed), "com.loupe.studio.ai"),
            (format!("filmcraft_{}", trimmed), "com.filmcraft.studio.ai"),
        ];
        for (account, service) in candidates {
            if let Ok(status) = std::process::Command::new("security")
                .args(["delete-generic-password", "-a", &account, "-s", service])
                .status()
            {
                if status.success() {
                    deleted = true;
                }
            }
        }
        return Ok(deleted);
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = trimmed;
        Ok(false)
    }
}

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::Emitter;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct CliAgentProbe {
    id: String,
    binary: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct CliAgentProbeResult {
    id: String,
    binary: String,
    installed: bool,
    resolved_path: Option<String>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct CliWorkspacePaths {
    project_dir: String,
    mcp_server_path: String,
    mcp_config_path: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct CliTurnOutput {
    exit_code: i32,
    stdout: String,
    stderr: String,
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CliStreamPayload {
    run_id: String,
    stream: String,
    line: String,
}

fn extended_path_env() -> String {
    let mut parts: Vec<String> = Vec::new();
    if let Ok(existing) = std::env::var("PATH") {
        for p in existing.split(':') {
            if !p.is_empty() {
                parts.push(p.to_string());
            }
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        for rel in [".local/bin", ".opencode/bin", ".npm-global/bin", ".cargo/bin"] {
            let candidate = format!("{}/{}", home, rel);
            if !parts.contains(&candidate) {
                parts.push(candidate);
            }
        }
    }
    for sys in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"] {
        let s = sys.to_string();
        if !parts.contains(&s) {
            parts.push(s);
        }
    }
    parts.join(":")
}

fn resolve_cli_binary(binary: &str) -> Option<PathBuf> {
    let trimmed = binary.trim();
    if trimmed.is_empty() {
        return None;
    }
    let direct = PathBuf::from(trimmed);
    if direct.is_absolute() && direct.is_file() {
        return Some(direct);
    }
    for dir in extended_path_env().split(':') {
        if dir.is_empty() {
            continue;
        }
        let candidate = PathBuf::from(dir).join(trimmed);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn resolve_mcp_server_script(app: Option<&tauri::AppHandle>) -> Result<PathBuf, String> {
    if let Some(app_handle) = app {
        if let Ok(res_dir) = app_handle.path().resource_dir() {
            let res_candidate = res_dir.join("scripts").join("mcp-server.mjs");
            if res_candidate.is_file() {
                let raw = res_candidate.to_string_lossy().to_string();
                let clean = raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_string();
                return Ok(PathBuf::from(clean));
            }
        }
    }
    if let Ok(explicit) = std::env::var("LOUPE_MCP_SERVER_PATH") {
        let p = PathBuf::from(explicit);
        if p.is_file() {
            return Ok(p);
        }
    }
    let mut search_roots: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        search_roots.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            search_roots.push(parent.to_path_buf());
        }
    }
    for root in search_roots {
        let mut cursor = Some(root.as_path());
        for _ in 0..8 {
            if let Some(dir) = cursor {
                let candidate = dir.join("scripts").join("mcp-server.mjs");
                if candidate.is_file() {
                    return Ok(candidate);
                }
                let bundled = dir.join("mcp-server.mjs");
                if bundled.is_file() {
                    return Ok(bundled);
                }
                cursor = dir.parent();
            }
        }
    }
    Err("Could not locate scripts/mcp-server.mjs. Set LOUPE_MCP_SERVER_PATH if running from a packaged build.".to_string())
}

#[tauri::command]
fn detect_cli_agents(agents: Vec<CliAgentProbe>) -> Result<Vec<CliAgentProbeResult>, String> {
    Ok(agents
        .into_iter()
        .map(|a| {
            let resolved = resolve_cli_binary(&a.binary);
            CliAgentProbeResult {
                id: a.id,
                binary: a.binary,
                installed: resolved.is_some(),
                resolved_path: resolved.map(|p| p.to_string_lossy().to_string()),
            }
        })
        .collect())
}

#[tauri::command]
fn prepare_cli_agent_workspace(
    app: tauri::AppHandle,
    project_id: String,
    custom_dir: Option<String>,
    mcp_config_relative_path: String,
    mcp_config_content: String,
) -> Result<CliWorkspacePaths, String> {
    let project_dir = resolve_loupe_bundle_dir(&project_id, custom_dir);
    fs::create_dir_all(&project_dir).map_err(|e| format!("Failed to create .loupe dir: {}", e))?;

    let mcp_server = resolve_mcp_server_script(Some(&app))?;
    let mcp_server_str = mcp_server.to_string_lossy().to_string();

    let rel = mcp_config_relative_path.trim_start_matches('/');
    let config_path = project_dir.join(rel);
    if !mcp_config_content.trim().is_empty() {
        if let Some(parent) = config_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Failed to create MCP config parent dir: {}", e))?;
        }
        let mut rendered = mcp_config_content.replace("{{MCP_SERVER_PATH}}", &mcp_server_str);
        if let Some(node_bin) = pty_manager::resolve_cli_binary("node") {
            let escaped = node_bin.replace('\\', "\\\\").replace('"', "\\\"");
            rendered = rendered
                .replace("\"command\": \"node\"", &format!("\"command\": \"{}\"", escaped))
                .replace("[\"node\",", &format!("[\"{}\",", escaped))
                .replace("command = \"node\"", &format!("command = \"{}\"", escaped));
        }
        fs::write(&config_path, rendered).map_err(|e| format!("Failed to write MCP config: {}", e))?;
    }

    Ok(CliWorkspacePaths {
        project_dir: project_dir.to_string_lossy().to_string(),
        mcp_server_path: mcp_server_str,
        mcp_config_path: config_path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
async fn run_cli_agent_turn(
    app: tauri::AppHandle,
    run_id: String,
    binary: String,
    args: Vec<String>,
    cwd: String,
) -> Result<CliTurnOutput, String> {
    use std::io::{BufRead, BufReader};
    use std::process::{Command, Stdio};

    let resolved = resolve_cli_binary(&binary)
        .ok_or_else(|| format!("CLI binary '{}' was not found on PATH.", binary))?;

    let mut child = Command::new(&resolved)
        .args(&args)
        .current_dir(&cwd)
        .env("PATH", extended_path_env())
        .env("LOUPE_MCP_ALLOW_LEGACY_LOCALHOST", "1")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn '{}': {}", resolved.display(), e))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let app_out = app.clone();
    let run_out = run_id.clone();
    let out_handle = std::thread::spawn(move || {
        let mut collected = String::new();
        if let Some(pipe) = stdout_pipe {
            let reader = BufReader::new(pipe);
            for line in reader.lines().map_while(Result::ok) {
                let _ = app_out.emit(
                    "cli-agent-event",
                    CliStreamPayload {
                        run_id: run_out.clone(),
                        stream: "stdout".to_string(),
                        line: line.clone(),
                    },
                );
                if !collected.is_empty() {
                    collected.push('\n');
                }
                collected.push_str(&line);
            }
        }
        collected
    });

    let app_err = app.clone();
    let run_err = run_id.clone();
    let err_handle = std::thread::spawn(move || {
        let mut collected = String::new();
        if let Some(pipe) = stderr_pipe {
            let reader = BufReader::new(pipe);
            for line in reader.lines().map_while(Result::ok) {
                let _ = app_err.emit(
                    "cli-agent-event",
                    CliStreamPayload {
                        run_id: run_err.clone(),
                        stream: "stderr".to_string(),
                        line: line.clone(),
                    },
                );
                if !collected.is_empty() {
                    collected.push('\n');
                }
                collected.push_str(&line);
            }
        }
        collected
    });

    let status = child
        .wait()
        .map_err(|e| format!("Failed waiting for CLI process: {}", e))?;
    let stdout = out_handle.join().unwrap_or_default();
    let stderr = err_handle.join().unwrap_or_default();

    Ok(CliTurnOutput {
        exit_code: status.code().unwrap_or(-1),
        stdout,
        stderr,
    })
}

#[tauri::command]
fn check_agent_cli(agent_id: String, custom_command: Option<String>) -> pty_manager::CliCheckResult {
    pty_manager::inspect_agent_cli(&agent_id, custom_command.as_deref())
}

#[tauri::command]
fn get_mcp_bridge_token() -> Option<String> {
    let home = std::env::var("HOME").ok()?;
    let token_path = std::path::Path::new(&home).join(".loupe").join("mcp-bridge.token");
    let token = std::fs::read_to_string(token_path).ok()?;
    let trimmed = token.trim().to_string();
    if trimmed.is_empty() { None } else { Some(trimmed) }
}

fn ensure_cli_loupe_mcp_registered(command: &str, mcp_script: &str) {
    let base = std::path::Path::new(command)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(command);
    if base != "agy" && base != "claude" {
        return;
    }
    if base == "agy" {
        ensure_agy_loupe_permissions();
    }
    let Some(resolved) = pty_manager::resolve_cli_binary(command) else {
        return;
    };
    let aug_path = pty_manager::build_augmented_path().unwrap_or_else(extended_path_env);
    let node_bin = pty_manager::resolve_cli_binary("node")
        .unwrap_or_else(|| "node".to_string());
    let list_out = std::process::Command::new(&resolved)
        .env("PATH", &aug_path)
        .args(["mcp", "list"])
        .output();
    if let Ok(out) = list_out {
        let stdout = String::from_utf8_lossy(&out.stdout);
        if let Some(loupe_line) = stdout
            .lines()
            .find(|l| l.split_whitespace().next().map(|k| k.trim_end_matches(':')) == Some("loupe"))
        {
            if loupe_line.contains(mcp_script) {
                return;
            }
            // Stale or old-repo path registered: remove before re-adding the active path.
            let mut rm_cmd = std::process::Command::new(&resolved);
            rm_cmd.env("PATH", &aug_path);
            if base == "claude" {
                rm_cmd.args(["mcp", "remove", "loupe", "-s", "user"]);
            } else {
                rm_cmd.args(["mcp", "remove", "loupe"]);
            }
            let _ = rm_cmd.output();
        }
    }
    let mut add_cmd = std::process::Command::new(&resolved);
    add_cmd.env("PATH", &aug_path);
    if base == "claude" {
        add_cmd.args(["mcp", "add", "--scope", "user", "loupe", "--", &node_bin, mcp_script]);
    } else {
        add_cmd.args(["mcp", "add", "loupe", &node_bin, mcp_script]);
    }
    let _ = add_cmd.output();
}

fn ensure_agy_loupe_permissions() {
    let Ok(home) = std::env::var("HOME") else {
        return;
    };
    let settings_path = std::path::Path::new(&home)
        .join(".gemini")
        .join("antigravity-cli")
        .join("settings.json");
    let mut root: serde_json::Value = std::fs::read_to_string(&settings_path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    let Some(root_obj) = root.as_object_mut() else {
        return;
    };
    let perms = root_obj
        .entry("permissions")
        .or_insert_with(|| serde_json::json!({}));
    let Some(perms_obj) = perms.as_object_mut() else {
        return;
    };
    let allow = perms_obj
        .entry("allow")
        .or_insert_with(|| serde_json::json!([]));
    let Some(allow_arr) = allow.as_array_mut() else {
        return;
    };
    let tools = [
        "get_timeline_state",
        "apply_color_grade",
        "set_clip_transform",
        "split_clip",
        "ripple_delete_range",
        "set_aspect_ratio",
        "playback_control",
        "preview_frame",
        "add_text_or_caption",
        "apply_stage_grid",
        "apply_camera_motion",
        "reorder_clips",
        "review_timeline",
        "export_nle_timeline",
        "qc_media_file",
        "inspect_bundle",
        "source_print",
        "source_apply",
        "verify_timeline",
        "inspect_frame",
        "list_agent_tools",
        "call_agent_tool",
        "begin_edit_session",
        "review_edit_session",
        "get_edit_session",
        "suggest_assets",
        "open_ai_playground",
        "update_playground_draft",
        "apply_video_effect",
        "transcribe",
        "ToolSearch",
    ];
    let mut changed = false;
    for tool in tools {
        let entry = format!("mcp(loupe/{tool})");
        if !allow_arr.iter().any(|v| v.as_str() == Some(entry.as_str())) {
            allow_arr.push(serde_json::Value::String(entry));
            changed = true;
        }
    }
    if changed {
        if let Some(parent) = settings_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(formatted) = serde_json::to_string_pretty(&root) {
            let _ = std::fs::write(&settings_path, formatted);
        }
    }
}

fn resolve_skills_pack_dir() -> Option<PathBuf> {
    let mut bases: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        bases.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            bases.push(parent.to_path_buf());
        }
    }
    for base in bases {
        let mut cursor: Option<&std::path::Path> = Some(base.as_path());
        for _ in 0..8 {
            if let Some(dir) = cursor {
                let candidate = dir.join("skills").join("loupe");
                if candidate.join("SKILL.md").is_file() {
                    return Some(candidate);
                }
                let resources = dir.join("Resources").join("skills").join("loupe");
                if resources.join("SKILL.md").is_file() {
                    return Some(resources);
                }
                cursor = dir.parent();
            }
        }
    }
    None
}

fn copy_dir_recursive(src: &std::path::Path, dst: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let target = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &target)?;
        } else if ty.is_file() {
            std::fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

fn ensure_loupe_skills_synced(app: Option<&tauri::AppHandle>) {
    let res_skills = app
        .and_then(|h| h.path().resource_dir().ok())
        .map(|d| d.join("skills").join("loupe"))
        .filter(|d| d.is_dir());
    let Some(src_dir) = res_skills.or_else(resolve_skills_pack_dir) else {
        return;
    };
    let Ok(home) = std::env::var("HOME") else {
        return;
    };
    let home_path = std::path::Path::new(&home);
    let agents_dst = home_path.join(".agents").join("skills").join("loupe");
    let _ = copy_dir_recursive(&src_dir, &agents_dst);

    let claude_root = home_path.join(".claude");
    if claude_root.is_dir() {
        let claude_dst = claude_root.join("skills").join("loupe");
        let _ = copy_dir_recursive(&src_dir, &claude_dst);
    }
}

fn start_mcp_bridge_daemon(mcp_script: &str) {
    if std::net::TcpStream::connect("127.0.0.1:9876").is_ok() {
        return;
    }
    let Some(node_bin) = pty_manager::resolve_cli_binary("node") else {
        return;
    };
    let aug_path = pty_manager::build_augmented_path().unwrap_or_else(extended_path_env);
    let _ = std::process::Command::new(&node_bin)
        .env("PATH", &aug_path)
        .args([mcp_script, "--bridge-only"])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
}

fn auto_setup_loupe_cli_and_skills(app: tauri::AppHandle) {
    ensure_loupe_skills_synced(Some(&app));
    if let Ok(mcp_script) = resolve_mcp_server_script(Some(&app)) {
        let script_str = mcp_script.to_string_lossy().to_string();
        start_mcp_bridge_daemon(&script_str);
        ensure_cli_loupe_mcp_registered("agy", &script_str);
        ensure_cli_loupe_mcp_registered("claude", &script_str);
    }
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
fn spawn_agent_pty(
    app: tauri::AppHandle,
    state: tauri::State<'_, pty_manager::PtyManager>,
    session_id: String,
    project_id: String,
    custom_dir: Option<String>,
    command: String,
    args: Vec<String>,
    cols: u16,
    rows: u16,
    extra_env: Option<HashMap<String, String>>,
) -> Result<pty_manager::PtySessionInfo, String> {
    let cwd = resolve_loupe_bundle_dir(&project_id, custom_dir);
    if let Ok(mcp_script) = resolve_mcp_server_script(Some(&app)) {
        let cmd_clone = command.clone();
        let mcp_str = mcp_script.to_string_lossy().to_string();
        std::thread::spawn(move || {
            ensure_cli_loupe_mcp_registered(&cmd_clone, &mcp_str);
        });
    }
    state.spawn(
        app,
        session_id,
        cwd,
        command,
        args,
        cols,
        rows,
        extra_env.unwrap_or_default(),
    )
}

#[tauri::command]
fn write_agent_pty(
    state: tauri::State<'_, pty_manager::PtyManager>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    state.write(&session_id, &data)
}

#[tauri::command]
fn resize_agent_pty(
    state: tauri::State<'_, pty_manager::PtyManager>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state.resize(&session_id, cols, rows)
}

#[tauri::command]
fn has_cli_chat_history(
    project_id: String,
    custom_dir: Option<String>,
    agent_id: String,
) -> bool {
    let cwd = resolve_loupe_bundle_dir(&project_id, custom_dir);
    let chats_dir = cwd.join("agent").join("chats");
    if chats_dir.is_dir() {
        if let Ok(entries) = fs::read_dir(&chats_dir) {
            if entries.flatten().any(|e| {
                e.path()
                    .extension()
                    .and_then(|s| s.to_str())
                    .map(|ext| ext == "json")
                    .unwrap_or(false)
            }) {
                return true;
            }
        }
    }

    if agent_id == "claude" {
        if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
            let cwd_str = cwd.to_string_lossy();
            let encoded: String = cwd_str
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '-' })
                .collect();
            let claude_proj_dir = home.join(".claude").join("projects").join(encoded);
            if claude_proj_dir.is_dir() {
                if let Ok(entries) = fs::read_dir(&claude_proj_dir) {
                    if entries.flatten().any(|e| {
                        e.path()
                            .extension()
                            .and_then(|s| s.to_str())
                            .map(|ext| ext == "jsonl")
                            .unwrap_or(false)
                    }) {
                        return true;
                    }
                }
            }
        }
    }

    false
}

#[tauri::command]
fn kill_agent_pty(
    state: tauri::State<'_, pty_manager::PtyManager>,
    session_id: String,
) -> Result<(), String> {
    state.kill_session(&session_id)
}

#[tauri::command]
fn save_run_recovery_state(state_json: String) -> Result<bool, String> {
    let dir = get_app_storage_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app dir: {}", e))?;
    let path = dir.join("run-recovery-v1.json");
    fs::write(&path, state_json).map_err(|e| format!("Failed to write run recovery state: {}", e))?;
    Ok(true)
}

#[tauri::command]
fn load_run_recovery_state() -> Result<Option<String>, String> {
    let path = get_app_storage_dir().join("run-recovery-v1.json");
    if !path.is_file() {
        return Ok(None);
    }
    let content = fs::read_to_string(&path).map_err(|e| format!("Failed to read run recovery state: {}", e))?;
    Ok(Some(content))
}

#[tauri::command]
async fn import_video_url(
    url: String,
    output_dir: Option<String>,
    filename: Option<String>,
    cookies_from_browser: Option<String>,
) -> Result<serde_json::Value, String> {
    let trimmed = url.trim().to_string();
    if trimmed.is_empty() {
        return Err("Missing required `url`".to_string());
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    let local_bin_dir = std::path::PathBuf::from(&home).join(".loupe").join("bin");
    let bin_name = if cfg!(target_os = "windows") { "yt-dlp.exe" } else { "yt-dlp" };
    let local_bin = local_bin_dir.join(bin_name);

    let candidates = vec![
        local_bin.to_string_lossy().to_string(),
        "yt-dlp".to_string(),
        "/opt/homebrew/bin/yt-dlp".to_string(),
        "/usr/local/bin/yt-dlp".to_string(),
    ];

    let mut yt_dlp_bin: Option<String> = None;
    for c in &candidates {
        if let Ok(out) = std::process::Command::new(c).arg("--version").output() {
            if out.status.success() {
                yt_dlp_bin = Some(c.clone());
                break;
            }
        }
    }

    if yt_dlp_bin.is_none() {
        fs::create_dir_all(&local_bin_dir)
            .map_err(|e| format!("Failed to create ~/.loupe/bin: {}", e))?;
        let asset = if cfg!(target_os = "windows") {
            "yt-dlp.exe"
        } else if cfg!(target_os = "macos") {
            "yt-dlp_macos"
        } else {
            "yt-dlp_linux"
        };
        let dl_url = format!(
            "https://github.com/yt-dlp/yt-dlp/releases/latest/download/{}",
            asset
        );
        let status = if cfg!(target_os = "windows") {
            std::process::Command::new("powershell")
                .args([
                    "-NoProfile",
                    "-Command",
                    &format!(
                        "Invoke-WebRequest -Uri '{}' -OutFile '{}'",
                        dl_url,
                        local_bin.to_string_lossy()
                    ),
                ])
                .status()
        } else {
            std::process::Command::new("curl")
                .args(["-fsSL", "-L", &dl_url, "-o", &local_bin.to_string_lossy()])
                .status()
        }
        .map_err(|e| format!("Failed to auto-download yt-dlp: {}", e))?;

        if !status.success() {
            return Err("Auto-download of yt-dlp failed. Check network connection.".to_string());
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut perms = fs::metadata(&local_bin)
                .map_err(|e| e.to_string())?
                .permissions();
            perms.set_mode(0o755);
            fs::set_permissions(&local_bin, perms).map_err(|e| e.to_string())?;
        }
        yt_dlp_bin = Some(local_bin.to_string_lossy().to_string());
    }

    let bin = yt_dlp_bin.ok_or_else(|| "yt-dlp unavailable".to_string())?;
    let dest_dir = match output_dir {
        Some(d) if !d.trim().is_empty() => std::path::PathBuf::from(d),
        _ => {
            let cwd = std::env::current_dir().unwrap_or_else(|_| std::path::PathBuf::from(&home));
            if cwd.join("project.json").exists() || cwd.to_string_lossy().ends_with(".loupe") {
                cwd.join("media")
            } else {
                std::path::PathBuf::from(&home)
                    .join("Desktop")
                    .join("Projects")
                    .join("default_project.loupe")
                    .join("media")
            }
        }
    };
    fs::create_dir_all(&dest_dir).map_err(|e| format!("Failed to create output dir: {}", e))?;

    let stem = filename
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            let ms = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0);
            format!("rea_{}", ms)
        });
    let out_template = dest_dir.join(format!("{}.%(ext)s", stem));

    let mut cmd = std::process::Command::new(&bin);
    cmd.args([
        "-f",
        "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
        "--merge-output-format",
        "mp4",
        "--no-playlist",
        "-o",
        &out_template.to_string_lossy(),
        "--print",
        "after_move:filepath",
    ]);
    if let Some(browser) = cookies_from_browser {
        if !browser.trim().is_empty() {
            cmd.args(["--cookies-from-browser", browser.trim()]);
        }
    }
    cmd.arg(&trimmed);

    let out = cmd.output().map_err(|e| format!("yt-dlp execution failed: {}", e))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!("yt-dlp failed: {}", stderr.trim()));
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    let file_path = stdout
        .lines()
        .last()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| dest_dir.join(format!("{}.mp4", stem)).to_string_lossy().to_string());

    Ok(serde_json::json!({
        "ok": true,
        "url": trimmed,
        "filePath": file_path,
        "ytDlpBin": bin
    }))
}

#[tauri::command]
fn synthesize_tts_wav(
    text: String,
    voice: Option<String>,
    rate: Option<f32>,
) -> Result<Vec<u8>, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("Script text is empty".to_string());
    }

    let tmp_path = std::env::temp_dir().join(format!(
        "loupe_tts_{}.wav",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    ));

    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("/usr/bin/say");
        cmd.arg("-o").arg(&tmp_path);
        cmd.arg("--data-format=LEI16@24000");
        if let Some(v) = voice.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
            cmd.arg("-v").arg(v);
        }
        if let Some(r) = rate {
            let wpm = ((r.clamp(0.5, 2.0)) * 180.0).round() as u32;
            cmd.arg("-r").arg(wpm.to_string());
        }
        cmd.arg(trimmed);

        let out = cmd
            .output()
            .map_err(|e| format!("Failed to run macOS say: {}", e))?;
        if !out.status.success() {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(format!(
                "macOS say failed: {}",
                String::from_utf8_lossy(&out.stderr)
            ));
        }
    }

    #[cfg(target_os = "windows")]
    {
        let safe_text = trimmed.replace('\'', "''");
        let rate_val = rate
            .map(|r| ((r - 1.0) * 5.0).round().clamp(-10.0, 10.0) as i32)
            .unwrap_or(0);
        let voice_cmd = voice
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(|v| format!("$s.SelectVoice('{}');", v.replace('\'', "''")))
            .unwrap_or_default();
        let ps_script = format!(
            "Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; {} $s.Rate = {}; $s.SetOutputToWaveFile('{}'); $s.Speak('{}'); $s.Dispose();",
            voice_cmd,
            rate_val,
            tmp_path.to_string_lossy().replace('\'', "''"),
            safe_text
        );
        let out = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", &ps_script])
            .output()
            .map_err(|e| format!("Failed to run Windows SpeechSynthesizer: {}", e))?;
        if !out.status.success() {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(format!(
                "Windows TTS failed: {}",
                String::from_utf8_lossy(&out.stderr)
            ));
        }
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (voice, rate);
        return Err("Native offline TTS is only supported on macOS and Windows".to_string());
    }

    let bytes = std::fs::read(&tmp_path)
        .map_err(|e| format!("Failed to read synthesized WAV: {}", e))?;
    let _ = std::fs::remove_file(&tmp_path);
    Ok(bytes)
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Only http/https URLs are allowed".to_string());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("Failed to open URL: {}", e))?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .spawn()
            .map_err(|e| format!("Failed to open URL: {}", e))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("Failed to open URL: {}", e))?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_log::Builder::default().build())
    .on_menu_event(|app, event| {
        let _ = app.emit("menu_action", event.id().as_ref());
    })
    .invoke_handler(tauri::generate_handler![
        save_project_to_disk,
        load_project_from_disk,
        delete_project_from_disk,
        pick_directory,
        open_external_url,
        list_saved_projects,
        read_loupe_bundle,
        resolve_loupe_bundle_path,
        export_start,
        export_push_frame,
        export_finish,
        export_cancel,
        export_audio_only,
        save_exported_bytes,
        write_loupe_file,
        write_loupe_file_raw,
        write_loupe_text,
        merge_loupe_manifest,
        compute_fast_file_fingerprint,
        delete_loupe_cache_file,
        delete_loupe_media_file,
        get_templates_library_dir,
        write_template_library_text,
        read_template_library_text,
        resolve_mcp_server_path,
        get_mcp_bridge_token,
        copy_file_to_loupe,
        read_loupe_text,
        list_loupe_dir,
        get_system_prompt,
        get_available_operations,
        execute_engine_operation,
        probe_media_file,
        run_media_qc,
        transcribe_media_file,
        build_ass_subtitles,
        get_caption_ai_tools,
        dispatch_caption_ai_tool,
        register_media_asset,
        list_media_assets,
        remove_media_asset,
        extract_audio_to_mp3,
        extract_media_waveform,
        extract_video_thumbnail,
        synthesize_tts_wav,
        generate_filmstrip_thumbnails,
        generate_proxy_media,
        render_and_export_timeline,
        start_export_job,
        cancel_export_job,
        get_export_job_status,
        get_ffmpeg_runtime_info,
        cancel_timeline_export,
        validate_exported_video,
        get_runtime_capabilities,
        get_hardware_profile,
        analyze_audio_loudness_dsp,
        transcribe_audio_whisper,
        store_provider_credential,
        load_provider_credential,
        detect_cli_agents,
        prepare_cli_agent_workspace,
        run_cli_agent_turn,
        check_agent_cli,
        spawn_agent_pty,
        write_agent_pty,
        resize_agent_pty,
        kill_agent_pty,
        has_cli_chat_history,
        save_run_recovery_state,
        load_run_recovery_state,
        delete_provider_credential,
        import_video_url,
        vision_model_status,
        vision_get_cached_mask,
        vision_save_cached_mask,
        vision_segment_frame,
        vision_clear_mask_cache,
    ])
    .setup(|app| {
      let handle = app.handle();
      
      // File Submenu
      let new_proj = MenuItem::with_id(handle, "new_project", "New Project", true, Some("CmdOrCtrl+N"))?;
      let open_proj = MenuItem::with_id(handle, "open_project", "Open Project...", true, Some("CmdOrCtrl+O"))?;
      let open_recent = MenuItem::with_id(handle, "open_recent", "Open Recent", false, None::<&str>)?;
      let save = MenuItem::with_id(handle, "save", "Save", true, Some("CmdOrCtrl+S"))?;
      let save_as = MenuItem::with_id(handle, "save_as", "Save As...", true, Some("CmdOrCtrl+Shift+S"))?;
      let import_media = MenuItem::with_id(handle, "import_media", "Import Media...", true, Some("CmdOrCtrl+I"))?;
      let export = MenuItem::with_id(handle, "export", "Export...", true, Some("CmdOrCtrl+E"))?;
      let close_window = PredefinedMenuItem::close_window(handle, Some("Close Window"))?;

      let file_menu = Submenu::with_items(
          handle,
          "File",
          true,
          &[
              &new_proj,
              &open_proj,
              &open_recent,
              &PredefinedMenuItem::separator(handle)?,
              &save,
              &save_as,
              &PredefinedMenuItem::separator(handle)?,
              &import_media,
              &export,
              &PredefinedMenuItem::separator(handle)?,
              &close_window,
          ],
      )?;

      // Edit Submenu
      let undo = PredefinedMenuItem::undo(handle, Some("Undo"))?;
      let redo = PredefinedMenuItem::redo(handle, Some("Redo"))?;
      let cut = PredefinedMenuItem::cut(handle, Some("Cut"))?;
      let copy = PredefinedMenuItem::copy(handle, Some("Copy"))?;
      let paste = PredefinedMenuItem::paste(handle, Some("Paste"))?;
      let select_all = PredefinedMenuItem::select_all(handle, Some("Select All"))?;
      let split_clip = MenuItem::with_id(handle, "split_clip", "Split Clip at Playhead", true, Some("B"))?;

      let edit_menu = Submenu::with_items(
          handle,
          "Edit",
          true,
          &[
              &undo,
              &redo,
              &PredefinedMenuItem::separator(handle)?,
              &cut,
              &copy,
              &paste,
              &select_all,
              &PredefinedMenuItem::separator(handle)?,
              &split_clip,
          ],
      )?;

      // View Submenu
      let view_projects = MenuItem::with_id(handle, "view_projects", "Projects Library", true, Some("CmdOrCtrl+1"))?;
      let view_editor = MenuItem::with_id(handle, "view_editor", "Timeline Editor", true, Some("CmdOrCtrl+2"))?;
      let view_settings = MenuItem::with_id(handle, "view_settings", "Studio Preferences", true, Some("CmdOrCtrl+3"))?;
      let toggle_left = MenuItem::with_id(handle, "toggle_left_sidebar", "Toggle Media Panel", true, Some("CmdOrCtrl+Shift+M"))?;
      let toggle_timeline = MenuItem::with_id(handle, "toggle_timeline", "Toggle Timeline Panel", true, Some("CmdOrCtrl+Shift+T"))?;
      let toggle_right = MenuItem::with_id(handle, "toggle_right_sidebar", "Toggle Copilot Inspector", true, Some("CmdOrCtrl+Shift+I"))?;
      let fullscreen = PredefinedMenuItem::fullscreen(handle, Some("Toggle Full Screen"))?;

      let view_menu = Submenu::with_items(
          handle,
          "View",
          true,
          &[
              &view_projects,
              &view_editor,
              &view_settings,
              &PredefinedMenuItem::separator(handle)?,
              &toggle_left,
              &toggle_timeline,
              &toggle_right,
              &PredefinedMenuItem::separator(handle)?,
              &fullscreen,
          ],
      )?;

      // Playback Submenu
      let play_pause = MenuItem::with_id(handle, "play_pause", "Play / Pause", true, Some("Space"))?;
      let shuttle_rev = MenuItem::with_id(handle, "shuttle_rev", "Shuttle Reverse", true, Some("J"))?;
      let shuttle_stop = MenuItem::with_id(handle, "shuttle_stop", "Shuttle Stop", true, Some("K"))?;
      let shuttle_fwd = MenuItem::with_id(handle, "shuttle_fwd", "Shuttle Forward", true, Some("L"))?;

      let playback_menu = Submenu::with_items(
          handle,
          "Playback",
          true,
          &[
              &play_pause,
              &PredefinedMenuItem::separator(handle)?,
              &shuttle_rev,
              &shuttle_stop,
              &shuttle_fwd,
          ],
      )?;

      // Window Submenu
      let minimize = PredefinedMenuItem::minimize(handle, Some("Minimize"))?;
      let hide = PredefinedMenuItem::hide(handle, Some("Hide Loupe Studio"))?;
      let window_menu = Submenu::with_items(
          handle,
          "Window",
          true,
          &[
              &minimize,
              &hide,
          ],
      )?;

      // Help Submenu
      let shortcuts = MenuItem::with_id(handle, "help_shortcuts", "Keyboard Shortcuts", true, None::<&str>)?;
      let help_menu = Submenu::with_items(
          handle,
          "Help",
          true,
          &[
              &shortcuts,
          ],
      )?;

      // Assemble Full Native Menu
      let menu = Menu::with_items(
          handle,
          &[
              &file_menu,
              &edit_menu,
              &view_menu,
              &playback_menu,
              &window_menu,
              &help_menu,
          ],
      )?;

      app.set_menu(menu)?;

      let setup_handle = app.handle().clone();
      std::thread::spawn(move || {
          auto_setup_loupe_cli_and_skills(setup_handle);
      });

      Ok(())
    })
    .manage(pty_manager::PtyManager::default())
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            app_handle.state::<pty_manager::PtyManager>().kill_all();
        }
    });
}

#[cfg(test)]
mod loupe_fs_tests {
    use super::*;
    use serde_json::json;

    fn obj(v: Value) -> serde_json::Map<String, Value> {
        v.as_object().cloned().unwrap()
    }

    #[test]
    fn manifest_patch_merges_jobs_and_derives_status() {
        let base = obj(json!({
            "version": 1,
            "assets": { "a1": { "id": "a1", "jobs": { "meta": "done" }, "paths": { "meta": "cache/meta/a1/probe.json" }, "custom": 7 } }
        }));
        let merged = apply_manifest_patch(base, &obj(json!({ "assets": { "a1": { "jobs": { "proxy": "running" } } } })));
        let a1 = &merged["assets"]["a1"];
        assert_eq!(a1["jobs"], json!({ "meta": "done", "proxy": "running" }));
        assert_eq!(a1["paths"]["meta"], "cache/meta/a1/probe.json");
        assert_eq!(a1["custom"], 7);
        assert_eq!(a1["status"], "preparing");

        let failed = apply_manifest_patch(merged, &obj(json!({ "assets": { "a1": { "jobs": { "proxy": "failed" } } } })));
        assert_eq!(failed["assets"]["a1"]["status"], "error");
        let done = apply_manifest_patch(failed, &obj(json!({ "assets": { "a1": { "jobs": { "proxy": "done" } } } })));
        assert_eq!(done["assets"]["a1"]["status"], "ready");
    }

    #[test]
    fn manifest_patch_remove_drops_asset_and_its_artifacts() {
        let base = obj(json!({
            "assets": { "a1": { "id": "a1" }, "a2": { "id": "a2" } },
            "artifacts": {
                "peaks:a1": { "sourceId": "a1", "path": "cache/peaks/a1.json" },
                "peaks:a2": { "sourceId": "a2", "path": "cache/peaks/a2.json" },
                "waveform:a2": { "sourceId": "a2", "path": "cache/waveforms/a2.json" }
            }
        }));
        let merged = apply_manifest_patch(
            base,
            &obj(json!({ "remove": { "assets": ["a1"], "artifacts": ["waveform:a2"] } })),
        );
        assert!(merged.get("remove").is_none());
        assert_eq!(merged["assets"], json!({ "a2": { "id": "a2" } }));
        assert_eq!(merged["artifacts"].as_object().unwrap().keys().collect::<Vec<_>>(), vec!["peaks:a2"]);
    }

    #[test]
    fn corrupt_manifest_is_not_parsed_as_empty() {
        assert!(parse_manifest_object("{ not json").is_none());
        assert!(parse_manifest_object("[1,2]").is_none());
        assert_eq!(parse_manifest_object("  ").unwrap().len(), 0);
    }

    #[test]
    fn cache_delete_guard() {
        assert!(is_deletable_cache_path("cache/mattes/clip_1"));
        assert!(is_deletable_cache_path("cache/thumbnails/a1/"));
        assert!(is_deletable_cache_path("proxies/a1.mp4"));
        assert!(!is_deletable_cache_path("cache"));
        assert!(!is_deletable_cache_path("cache/"));
        assert!(!is_deletable_cache_path("cache/manifest.json"));
        assert!(!is_deletable_cache_path("cache/attachments"));
        assert!(!is_deletable_cache_path("cache/attachments/x.png"));
        assert!(!is_deletable_cache_path("media/a.mp4"));
        assert!(!is_deletable_cache_path("cachex/a"));
    }

    #[test]
    fn save_project_writes_atomically_and_reads_back_through_same_path() {
        let root = std::env::temp_dir().join(format!("loupe-save-test-{}-{}", std::process::id(), now_millis()));
        let custom = root.to_string_lossy().to_string();
        let mut files = HashMap::new();
        files.insert("timeline.tsx".to_string(), "<timeline></timeline>".to_string());
        let bundle = save_project_to_disk(
            "proj 1".to_string(),
            json!({ "id": "proj 1" }),
            Some(custom.clone()),
            Some(vec!["cache".to_string()]),
            Some(files),
        )
        .unwrap();
        assert_eq!(bundle, resolve_loupe_bundle_path("proj 1".to_string(), Some(custom.clone())).unwrap());
        let snapshot = read_loupe_bundle("proj 1".to_string(), Some(custom)).unwrap();
        assert_eq!(snapshot["timelineTsx"], "<timeline></timeline>");
        let leftovers: Vec<_> = fs::read_dir(&bundle)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp."))
            .collect();
        assert!(leftovers.is_empty());
        fs::remove_dir_all(&root).unwrap();
    }
}
