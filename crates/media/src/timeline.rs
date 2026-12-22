use crate::composition::FlattenedOverlay;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TrackType {
    Video,
    Audio,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub name: String,
    pub track_type: TrackType,
    pub index: usize,
    pub muted: bool,
    pub solo: bool,
    pub locked: bool,
    pub visible: bool,
    pub volume: f32, // 0.0 to 2.0 (1.0 = unity)
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct TimeRange {
    pub start: f64,
    pub duration: f64,
}

impl TimeRange {
    pub fn new(start: f64, duration: f64) -> Self {
        Self {
            start: start.max(0.0),
            duration: duration.max(0.0),
        }
    }

    pub fn end(&self) -> f64 {
        self.start + self.duration
    }

    pub fn contains(&self, time: f64) -> bool {
        time >= self.start && time < self.end()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BlendMode {
    Normal,
    Multiply,
    Screen,
    Overlay,
    Darken,
    Lighten,
    ColorDodge,
}

impl Default for BlendMode {
    fn default() -> Self {
        Self::Normal
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Default)]
pub struct Vec2D {
    pub x: f64,
    pub y: f64,
}

impl Vec2D {
    pub fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Default)]
pub struct MirrorOptions {
    pub horizontal: bool,
    pub vertical: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Default)]
pub struct CropOptions {
    pub top: f64,
    pub bottom: f64,
    pub left: f64,
    pub right: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Keyframe<T> {
    pub time: f64,
    pub value: T,
    pub easing: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TransformKeyframes {
    #[serde(default)]
    pub position: Vec<Keyframe<Vec2D>>,
    #[serde(default)]
    pub scale: Vec<Keyframe<Vec2D>>,
    #[serde(default)]
    pub opacity: Vec<Keyframe<f64>>,
    #[serde(default)]
    pub rotation: Vec<Keyframe<f64>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ClipTransform {
    pub position: Vec2D,
    pub scale: Vec2D,
    pub rotation: f64,
    pub anchor: Vec2D,
    pub opacity: f64,
    pub blend_mode: BlendMode,
    pub mirror: MirrorOptions,
    pub crop: Option<CropOptions>,
    pub keyframes: Option<TransformKeyframes>,
}

impl Default for ClipTransform {
    fn default() -> Self {
        Self {
            position: Vec2D::new(0.0, 0.0),
            scale: Vec2D::new(1.0, 1.0),
            rotation: 0.0,
            anchor: Vec2D::new(0.5, 0.5),
            opacity: 1.0,
            blend_mode: BlendMode::Normal,
            mirror: MirrorOptions::default(),
            crop: None,
            keyframes: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct ExportColorGrade {
    #[serde(default)]
    pub enabled: Option<bool>,
    #[serde(default)]
    pub exposure: Option<f64>,
    #[serde(default)]
    pub contrast: Option<f64>,
    #[serde(default)]
    pub saturation: Option<f64>,
    #[serde(default)]
    pub temperature: Option<f64>,
    #[serde(default)]
    pub tint: Option<f64>,
    #[serde(default)]
    pub lut_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct ExportTextOverlay {
    pub text: String,
    #[serde(default)]
    pub font_size: Option<f64>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub position: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct ExportSlotRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct ExportSlotPlacement {
    pub draw_rect: ExportSlotRect,
    pub clip_rect: ExportSlotRect,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct ResolvedCompositionObject {
    #[serde(default, alias = "slotId")]
    pub slot_id: Option<String>,
    #[serde(default, alias = "trackId")]
    pub track_id: Option<String>,
    #[serde(default, alias = "sourceClipId")]
    pub source_clip_id: Option<String>,
    #[serde(default, alias = "filePath")]
    pub file_path: Option<String>,
    #[serde(default, alias = "drawRect")]
    pub draw_rect: ExportSlotRect,
    #[serde(default, alias = "clipRect")]
    pub clip_rect: ExportSlotRect,
    #[serde(default)]
    pub opacity: Option<f64>,
    #[serde(default, alias = "zIndex")]
    pub z_index: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimelineClip {
    pub id: String,
    pub name: String,
    pub asset_id: String,
    pub track_id: String,
    pub clip_type: TrackType,
    /// Non-destructive placement on the project timeline (timeline_in, duration)
    pub timeline_range: TimeRange,
    /// Non-destructive window into the original source asset (source_in, duration)
    pub source_range: TimeRange,
    /// Speed multiplier (1.0 = normal, 2.0 = 2x fast, 0.5 = slow mo)
    pub speed: f64,
    /// Audio gain for this clip (1.0 = 100%)
    pub volume: f32,
    /// Link ID pairing this video clip with its companion audio clip (or vice-versa)
    pub linked_clip_id: Option<String>,
    pub color: String,
    pub muted: bool,
    pub disabled: bool,
    pub file_path: Option<String>,
    /// Reactive 2D spatial transform, scale, mirroring, opacity, and keyframes
    #[serde(default)]
    pub transform: Option<ClipTransform>,
    #[serde(default)]
    pub color_grade: Option<ExportColorGrade>,
    #[serde(default)]
    pub text_overlay: Option<ExportTextOverlay>,
    #[serde(default)]
    pub fade_in: Option<f64>,
    #[serde(default)]
    pub fade_out: Option<f64>,
    /// Optional slot placement for Grid layouts (draw_rect scaled/positioned, clip_rect mask)
    #[serde(default, alias = "slotPlacement", alias = "slot_placement")]
    pub slot_placement: Option<ExportSlotPlacement>,
    #[serde(default, alias = "resolvedComposition", alias = "resolved_composition")]
    pub resolved_composition: Option<Vec<ResolvedCompositionObject>>,
    #[serde(default, alias = "stageSlots", alias = "stage_slots")]
    pub stage_slots: Option<serde_json::Value>,
    /// Optional path to a grayscale/alpha matte mask file (PNG or video) for cutout export
    #[serde(default, alias = "matteMaskPath", alias = "matte_mask_path")]
    pub matte_mask_path: Option<String>,
    /// When true, inverts the matte mask (erase subject instead of keeping subject)
    #[serde(default, alias = "matteInvert", alias = "matte_invert")]
    pub matte_invert: bool,
    /// Play the source window (`timeline duration * speed`) backwards.
    #[serde(default)]
    pub reverse: bool,
}

impl TimelineClip {
    /// Maps a global timeline timestamp to the exact source media timestamp
    pub fn source_time_at(&self, timeline_time: f64) -> Option<f64> {
        if !self.timeline_range.contains(timeline_time) {
            return None;
        }
        let delta = timeline_time - self.timeline_range.start;
        let source_time = self.source_range.start + (delta * self.speed);
        Some(source_time)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NleTimeline {
    pub id: String,
    pub name: String,
    pub timebase_fps: f64,
    pub tracks: Vec<Track>,
    pub clips: HashMap<String, TimelineClip>,
    #[serde(default)]
    pub overlays: Vec<FlattenedOverlay>,
}

impl Default for NleTimeline {
    fn default() -> Self {
        Self {
            id: format!("tl_{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis()),
            name: "Sequence 1".to_string(),
            timebase_fps: 30.0,
            tracks: vec![
                Track {
                    id: "v1".to_string(),
                    name: "Video 1".to_string(),
                    track_type: TrackType::Video,
                    index: 0,
                    muted: false,
                    solo: false,
                    locked: false,
                    visible: true,
                    volume: 1.0,
                },
                Track {
                    id: "a1".to_string(),
                    name: "Audio 1".to_string(),
                    track_type: TrackType::Audio,
                    index: 0,
                    muted: false,
                    solo: false,
                    locked: false,
                    visible: true,
                    volume: 1.0,
                },
            ],
            clips: HashMap::new(),
            overlays: Vec::new(),
        }
    }
}

impl NleTimeline {
    pub fn new(fps: f64) -> Self {
        let mut tl = Self::default();
        tl.timebase_fps = if fps > 0.0 { fps } else { 30.0 };
        tl
    }

    pub fn total_duration(&self) -> f64 {
        let clip_end = self
            .clips
            .values()
            .map(|c| c.timeline_range.end())
            .fold(0.0, f64::max);
        let overlay_end = self
            .overlays
            .iter()
            .map(|o| o.start + o.duration)
            .fold(0.0, f64::max);
        clip_end.max(overlay_end)
    }

    pub fn add_track(&mut self, track_type: TrackType, name: Option<String>) -> String {
        let prefix = match track_type {
            TrackType::Video => "v",
            TrackType::Audio => "a",
        };
        let count = self.tracks.iter().filter(|t| t.track_type == track_type).count() + 1;
        let id = format!("{}{}", prefix, count);
        let default_name = match track_type {
            TrackType::Video => format!("Video {}", count),
            TrackType::Audio => format!("Audio {}", count),
        };

        self.tracks.push(Track {
            id: id.clone(),
            name: name.unwrap_or(default_name),
            track_type,
            index: count - 1,
            muted: false,
            solo: false,
            locked: false,
            visible: true,
            volume: 1.0,
        });

        id
    }

    /// Adds a clip non-destructively to the timeline
    pub fn add_clip(&mut self, clip: TimelineClip) {
        self.clips.insert(clip.id.clone(), clip);
    }

    /// Non-destructively splits a clip at a given timeline position into two parts
    pub fn split_clip(&mut self, clip_id: &str, timeline_time: f64) -> Result<(String, String), String> {
        let clip = self.clips.get(clip_id).ok_or_else(|| format!("Clip not found: {}", clip_id))?.clone();

        if timeline_time <= clip.timeline_range.start || timeline_time >= clip.timeline_range.end() {
            return Err("Split point is outside clip boundaries".to_string());
        }

        let delta = timeline_time - clip.timeline_range.start;
        let part1_duration = delta;
        let part2_duration = clip.timeline_range.duration - delta;

        if part1_duration < 0.02 || part2_duration < 0.02 {
            return Err("Split segments are too small".to_string());
        }

        let source_delta = delta * clip.speed;

        // Part 1
        let mut part1 = clip.clone();
        part1.timeline_range.duration = part1_duration;
        part1.source_range.duration = source_delta;

        // Part 2
        let part2_id = format!("{}_split_{}", clip.id, std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis());
        let part2 = TimelineClip {
            id: part2_id.clone(),
            name: format!("{} (Cut)", clip.name),
            asset_id: clip.asset_id.clone(),
            track_id: clip.track_id.clone(),
            clip_type: clip.clip_type,
            timeline_range: TimeRange::new(timeline_time, part2_duration),
            source_range: TimeRange::new(clip.source_range.start + source_delta, clip.source_range.duration - source_delta),
            speed: clip.speed,
            volume: clip.volume,
            linked_clip_id: None,
            color: clip.color.clone(),
            muted: clip.muted,
            disabled: clip.disabled,
            file_path: clip.file_path.clone(),
            transform: clip.transform.clone(),
            color_grade: clip.color_grade.clone(),
            text_overlay: clip.text_overlay.clone(),
            fade_in: clip.fade_in,
            fade_out: clip.fade_out,
            slot_placement: clip.slot_placement.clone(),
            resolved_composition: clip.resolved_composition.clone(),
            stage_slots: clip.stage_slots.clone(),
            matte_mask_path: clip.matte_mask_path.clone(),
            matte_invert: clip.matte_invert,
            reverse: clip.reverse,
        };

        let part1_id = part1.id.clone();
        self.clips.insert(part1_id.clone(), part1);
        self.clips.insert(part2_id.clone(), part2);

        Ok((part1_id, part2_id))
    }

    /// Splits both a clip and its linked counterpart (e.g. video & audio together)
    pub fn split_linked_pair(
        &mut self,
        clip_id: &str,
        timeline_time: f64,
    ) -> Result<(String, String, Option<String>, Option<String>), String> {
        let (p1, p2) = self.split_clip(clip_id, timeline_time)?;
        
        let linked_id = self.clips.get(clip_id).and_then(|c| c.linked_clip_id.clone());
        let mut lp1 = None;
        let mut lp2 = None;

        if let Some(ref l_id) = linked_id {
            if let Ok((lp1_res, lp2_res)) = self.split_clip(l_id, timeline_time) {
                // Relink Part 1
                if let Some(c1) = self.clips.get_mut(&p1) {
                    c1.linked_clip_id = Some(lp1_res.clone());
                }
                if let Some(lc1) = self.clips.get_mut(&lp1_res) {
                    lc1.linked_clip_id = Some(p1.clone());
                }

                // Relink Part 2
                if let Some(c2) = self.clips.get_mut(&p2) {
                    c2.linked_clip_id = Some(lp2_res.clone());
                }
                if let Some(lc2) = self.clips.get_mut(&lp2_res) {
                    lc2.linked_clip_id = Some(p2.clone());
                }

                lp1 = Some(lp1_res);
                lp2 = Some(lp2_res);
            }
        }

        Ok((p1, p2, lp1, lp2))
    }

    /// Non-destructively trims the in-point of a clip
    pub fn trim_clip_in(&mut self, clip_id: &str, new_timeline_in: f64) -> Result<(), String> {
        let clip = self.clips.get_mut(clip_id).ok_or_else(|| format!("Clip not found: {}", clip_id))?;
        if new_timeline_in >= clip.timeline_range.end() - 0.05 {
            return Err("Trim-in cannot exceed clip end point".to_string());
        }

        let delta = new_timeline_in - clip.timeline_range.start;
        clip.timeline_range.start = new_timeline_in;
        clip.timeline_range.duration -= delta;
        clip.source_range.start += delta * clip.speed;
        clip.source_range.duration -= delta * clip.speed;

        Ok(())
    }

    /// Non-destructively trims the out-point of a clip
    pub fn trim_clip_out(&mut self, clip_id: &str, new_timeline_out: f64) -> Result<(), String> {
        let clip = self.clips.get_mut(clip_id).ok_or_else(|| format!("Clip not found: {}", clip_id))?;
        if new_timeline_out <= clip.timeline_range.start + 0.05 {
            return Err("Trim-out cannot precede clip start point".to_string());
        }

        let new_duration = new_timeline_out - clip.timeline_range.start;
        clip.timeline_range.duration = new_duration;
        clip.source_range.duration = new_duration * clip.speed;

        Ok(())
    }

    /// Ripple deletes a clip: removes it and shifts all subsequent clips on the same track backward
    pub fn ripple_delete(&mut self, clip_id: &str) -> Result<(), String> {
        let removed = self.clips.remove(clip_id).ok_or_else(|| format!("Clip not found: {}", clip_id))?;
        let track_id = removed.track_id;
        let deleted_start = removed.timeline_range.start;
        let deleted_duration = removed.timeline_range.duration;

        // Shift subsequent clips on the same track to close the gap
        for clip in self.clips.values_mut() {
            if clip.track_id == track_id && clip.timeline_range.start >= deleted_start {
                clip.timeline_range.start = (clip.timeline_range.start - deleted_duration).max(0.0);
            }
        }

        Ok(())
    }

    /// Duplicates a clip non-destructively and places it adjacent to the original
    pub fn duplicate_clip(&mut self, clip_id: &str, target_start: Option<f64>) -> Result<String, String> {
        let original = self.clips.get(clip_id).ok_or_else(|| format!("Clip not found: {}", clip_id))?.clone();
        let new_id = format!("{}_copy_{}", clip_id, std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis());
        let start = target_start.unwrap_or(original.timeline_range.end());

        let copy = TimelineClip {
            id: new_id.clone(),
            name: format!("{} Copy", original.name),
            asset_id: original.asset_id,
            track_id: original.track_id,
            clip_type: original.clip_type,
            timeline_range: TimeRange::new(start, original.timeline_range.duration),
            source_range: original.source_range,
            speed: original.speed,
            volume: original.volume,
            linked_clip_id: None,
            color: original.color,
            muted: original.muted,
            disabled: original.disabled,
            file_path: original.file_path,
            transform: original.transform,
            color_grade: original.color_grade,
            text_overlay: original.text_overlay,
            fade_in: original.fade_in,
            fade_out: original.fade_out,
            slot_placement: original.slot_placement,
            resolved_composition: original.resolved_composition,
            stage_slots: original.stage_slots,
            matte_mask_path: original.matte_mask_path,
            matte_invert: original.matte_invert,
            reverse: original.reverse,
        };

        self.clips.insert(new_id.clone(), copy);
        Ok(new_id)
    }

    /// Finds all active clips intersecting a timeline timestamp
    pub fn find_active_clips_at(&self, time: f64) -> (Vec<&TimelineClip>, Vec<&TimelineClip>) {
        let mut active_videos = Vec::new();
        let mut active_audios = Vec::new();

        for clip in self.clips.values() {
            if clip.disabled {
                continue;
            }
            if clip.timeline_range.contains(time) {
                match clip.clip_type {
                    TrackType::Video => active_videos.push(clip),
                    TrackType::Audio => active_audios.push(clip),
                }
            }
        }

        active_videos.sort_by_key(|c| c.track_id.clone());
        active_audios.sort_by_key(|c| c.track_id.clone());

        (active_videos, active_audios)
    }
}
