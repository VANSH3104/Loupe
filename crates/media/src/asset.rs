use crate::probe::MediaMetadata;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaAsset {
    pub id: String,
    pub name: String,
    pub file_path: String,
    pub kind: String, // "video" | "audio" | "image"
    pub metadata: MediaMetadata,
    pub created_at: u64,
    pub offline: bool,
    pub thumbnail_path: Option<String>,
    pub proxy_path: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AssetRegistry {
    pub assets: HashMap<String, MediaAsset>,
}

impl AssetRegistry {
    pub fn new() -> Self {
        Self {
            assets: HashMap::new(),
        }
    }

    pub fn register(&mut self, asset: MediaAsset) {
        self.assets.insert(asset.id.clone(), asset);
    }

    pub fn get(&self, id: &str) -> Option<&MediaAsset> {
        self.assets.get(id)
    }

    pub fn remove(&mut self, id: &str) -> Option<MediaAsset> {
        self.assets.remove(id)
    }

    pub fn list(&self) -> Vec<&MediaAsset> {
        let mut list: Vec<&MediaAsset> = self.assets.values().collect();
        list.sort_by_key(|a| a.created_at);
        list
    }

    pub fn save_to_file<P: AsRef<Path>>(&self, path: P) -> Result<(), String> {
        let json = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        if let Some(parent) = path.as_ref().parent() {
            let _ = fs::create_dir_all(parent);
        }
        fs::write(path, json).map_err(|e| e.to_string())
    }

    pub fn load_from_file<P: AsRef<Path>>(path: P) -> Result<Self, String> {
        let p = path.as_ref();
        if !p.exists() {
            return Ok(Self::new());
        }
        let content = fs::read_to_string(p).map_err(|e| e.to_string())?;
        serde_json::from_str(&content).map_err(|e| e.to_string())
    }

    pub fn verify_file_presence(&mut self) {
        for asset in self.assets.values_mut() {
            asset.offline = !PathBuf::from(&asset.file_path).exists();
        }
    }
}
