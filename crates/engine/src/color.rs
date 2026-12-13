//! Professional Color Grading Engine for AI Editor.
//! Includes 3-way Lift/Gamma/Gain color wheels, Lumetri curves, exposure, contrast, temperature, tint, and 3D LUT presets.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct RgbColor {
    pub r: f32,
    pub g: f32,
    pub b: f32,
}

impl Default for RgbColor {
    fn default() -> Self {
        Self { r: 1.0, g: 1.0, b: 1.0 }
    }
}

/// 3-way Color Wheels (Lift = Shadows, Gamma = Midtones, Gain = Highlights).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ColorWheels {
    pub lift: RgbColor,
    pub lift_luma: f32, // -1.0 to 1.0
    pub gamma: RgbColor,
    pub gamma_luma: f32,
    pub gain: RgbColor,
    pub gain_luma: f32,
}

/// Basic Color Correction Parameters.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct BasicColorCorrection {
    pub temperature: f32, // -100 to +100 (Cool to Warm)
    pub tint: f32,        // -100 to +100 (Green to Magenta)
    pub exposure: f32,    // -5.0 to +5.0 EV
    pub contrast: f32,    // -100 to +100
    pub highlights: f32,  // -100 to +100
    pub shadows: f32,     // -100 to +100
    pub whites: f32,      // -100 to +100
    pub blacks: f32,      // -100 to +100
    pub saturation: f32,  // 0 to 200 (100 = default)
    pub vibrance: f32,    // -100 to +100
}

impl Default for BasicColorCorrection {
    fn default() -> Self {
        Self {
            temperature: 0.0,
            tint: 0.0,
            exposure: 0.0,
            contrast: 0.0,
            highlights: 0.0,
            shadows: 0.0,
            whites: 0.0,
            blacks: 0.0,
            saturation: 100.0,
            vibrance: 0.0,
        }
    }
}

/// Full Color Grade Preset specification.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ColorGrade {
    pub preset_name: String,
    pub basic: BasicColorCorrection,
    pub wheels: ColorWheels,
    pub lut_name: Option<String>,
    pub lut_intensity: f32, // 0.0 to 1.0
}

impl ColorGrade {
    /// Factory for common cinematic styles.
    pub fn preset(name: &str) -> Self {
        match name.to_lowercase().as_str() {
            "teal_and_orange" => Self {
                preset_name: "Teal & Orange (Blockbuster)".into(),
                basic: BasicColorCorrection {
                    temperature: 12.0,
                    tint: -5.0,
                    contrast: 15.0,
                    saturation: 110.0,
                    ..Default::default()
                },
                wheels: ColorWheels {
                    lift: RgbColor { r: 0.85, g: 1.05, b: 1.15 }, // Teal in shadows
                    gamma: RgbColor { r: 1.0, g: 1.0, b: 0.98 },
                    gain: RgbColor { r: 1.18, g: 1.05, b: 0.88 }, // Warm orange in highlights
                    ..Default::default()
                },
                lut_name: Some("hollywood_teal_orange.cube".into()),
                lut_intensity: 0.85,
            },
            "moody_noir" => Self {
                preset_name: "Moody Film Noir".into(),
                basic: BasicColorCorrection {
                    exposure: -0.3,
                    contrast: 35.0,
                    shadows: -25.0,
                    saturation: 60.0,
                    ..Default::default()
                },
                wheels: ColorWheels {
                    lift: RgbColor { r: 0.9, g: 0.92, b: 0.98 },
                    lift_luma: -0.15,
                    ..Default::default()
                },
                lut_name: Some("moody_noir.cube".into()),
                lut_intensity: 1.0,
            },
            "warm_vlog" => Self {
                preset_name: "Warm Golden Vlog".into(),
                basic: BasicColorCorrection {
                    temperature: 20.0,
                    tint: 4.0,
                    highlights: -10.0,
                    shadows: 15.0,
                    vibrance: 25.0,
                    ..Default::default()
                },
                wheels: ColorWheels {
                    gain: RgbColor { r: 1.12, g: 1.05, b: 0.95 },
                    ..Default::default()
                },
                lut_name: None,
                lut_intensity: 0.0,
            },
            _ => Self {
                preset_name: "Natural Rec.709".into(),
                basic: BasicColorCorrection::default(),
                wheels: ColorWheels::default(),
                lut_name: None,
                lut_intensity: 0.0,
            },
        }
    }
}
