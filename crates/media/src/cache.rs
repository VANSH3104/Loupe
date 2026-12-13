use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};

pub fn get_app_data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("AI_EDITOR_DATA_DIR") {
        let p = PathBuf::from(custom);
        let _ = fs::create_dir_all(&p);
        return p;
    }

    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    let mut dir = PathBuf::from(home);
    dir.push(".ai-editor");

    // If writing to ~/.ai-editor fails (e.g. permission or sandbox test), fall back to /tmp/.ai-editor
    if fs::create_dir_all(&dir).is_err() {
        let mut fallback = std::env::temp_dir();
        fallback.push(".ai-editor");
        let _ = fs::create_dir_all(&fallback);
        return fallback;
    }

    dir
}

pub fn get_cache_dir(sub: &str) -> PathBuf {
    let mut dir = get_app_data_dir();
    dir.push("cache");
    dir.push(sub);
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn calculate_file_hash(path: &Path) -> String {
    let mut hasher = DefaultHasher::new();
    path.to_string_lossy().hash(&mut hasher);

    if let Ok(meta) = fs::metadata(path) {
        meta.len().hash(&mut hasher);
        if let Ok(modified) = meta.modified() {
            if let Ok(duration) = modified.duration_since(std::time::UNIX_EPOCH) {
                duration.as_millis().hash(&mut hasher);
            }
        }
    }

    format!("{:016x}", hasher.finish())
}

pub fn get_waveform_cache_path(file_hash: &str) -> PathBuf {
    let mut dir = get_cache_dir("waveforms");
    dir.push(format!("{}.json", file_hash));
    dir
}

pub fn load_waveform_cache(file_hash: &str) -> Option<Vec<f32>> {
    let path = get_waveform_cache_path(file_hash);
    if !path.exists() {
        return None;
    }
    let data = fs::read_to_string(path).ok()?;
    serde_json::from_str(&data).ok()
}

pub fn save_waveform_cache(file_hash: &str, peaks: &[f32]) -> Result<(), String> {
    let path = get_waveform_cache_path(file_hash);
    let json = serde_json::to_string(peaks).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())?;
    Ok(())
}
