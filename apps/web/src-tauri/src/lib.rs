use ai_editor_engine::op::OperationEntry;
use ai_editor_engine::prompt::PromptBuilder;
use ai_editor_engine::timeline::Timeline;
use ai_editor_media::{
    extract_audio_waveform, extract_video_frame_jpeg, generate_filmstrip_thumbnails as gen_filmstrip,
    generate_proxy_media as gen_proxy, probe_file, render_timeline, AssetRegistry, ExportSettings,
    MediaAsset, MediaMetadata, NleTimeline, ProxyOptions,
};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

static REGISTRY: Mutex<Option<AssetRegistry>> = Mutex::new(None);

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
fn probe_media_file(file_path: String) -> Result<MediaMetadata, String> {
    probe_file(&file_path)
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

#[tauri::command]
fn render_and_export_timeline(
    timeline_data: Value,
    settings: ExportSettings,
) -> Result<String, String> {
    let timeline: NleTimeline = serde_json::from_value(timeline_data)
        .map_err(|e| format!("Invalid timeline format: {}", e))?;
    render_timeline(&timeline, &settings)
}

fn get_app_storage_dir() -> PathBuf {
    let mut dir = ai_editor_media::get_app_data_dir();
    dir.push("projects");
    let _ = fs::create_dir_all(&dir);
    dir
}

#[tauri::command]
fn save_project_to_disk(
    project_id: String,
    data: Value,
    custom_dir: Option<String>,
) -> Result<String, String> {
    let dir = if let Some(custom) = custom_dir {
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
    };
    let mut path = dir;
    path.push(format!("{}.json", project_id));
    let content = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn load_project_from_disk(project_id: String) -> Result<Value, String> {
    let mut path = get_app_storage_dir();
    path.push(format!("{}.json", project_id));
    if !path.exists() {
        return Err("Project file not found".to_string());
    }
    let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let data: Value = serde_json::from_str(&content).map_err(|e| e.to_string())?;
    Ok(data)
}

#[tauri::command]
fn list_saved_projects() -> Result<Value, String> {
    let dir = get_app_storage_dir();
    let mut list = Vec::new();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().is_some_and(|ext| ext == "json") {
                if let Ok(content) = fs::read_to_string(&path) {
                    if let Ok(val) = serde_json::from_str::<Value>(&content) {
                        list.push(val);
                    }
                }
            }
        }
    }
    Ok(Value::Array(list))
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

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::Emitter;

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
        list_saved_projects,
        get_system_prompt,
        get_available_operations,
        execute_engine_operation,
        probe_media_file,
        register_media_asset,
        list_media_assets,
        remove_media_asset,
        extract_audio_to_mp3,
        extract_media_waveform,
        extract_video_thumbnail,
        generate_filmstrip_thumbnails,
        generate_proxy_media,
        render_and_export_timeline,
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
      let hide = PredefinedMenuItem::hide(handle, Some("Hide VK Video Studio"))?;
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

      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
