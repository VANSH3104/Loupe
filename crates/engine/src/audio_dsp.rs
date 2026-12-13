//! Real-time audio DSP, loudness normalization, and dialogue ducking.
//! Ported directly from FilmCraft's ITU-R BS.1770 / EBU R128 architecture.

use serde::{Deserialize, Serialize};

/// Broadcast and streaming integrated loudness standards.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum LoudnessStandard {
    /// YouTube / Spotify / Reels (-14.0 LUFS)
    StreamingYouTube,
    /// Apple Podcasts / Spotify Podcasts (-16.0 LUFS)
    Podcast,
    /// EBU R128 / European Broadcast (-23.0 LUFS)
    EbuR128,
    /// ATSC A/85 / US Television (-24.0 LUFS)
    AtscA85,
}

impl LoudnessStandard {
    pub fn target_lufs(self) -> f32 {
        match self {
            Self::StreamingYouTube => -14.0,
            Self::Podcast => -16.0,
            Self::EbuR128 => -23.0,
            Self::AtscA85 => -24.0,
        }
    }
}

/// Dialogue Auto-Ducking (lowering BGM when speaker is talking).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AudioDucking {
    pub enabled: bool,
    pub duck_amount_db: f32, // typically -12.0 dB to -18.0 dB
    pub threshold_lufs: f32, // dialogue threshold, e.g. -28.0 LUFS
    pub attack_ms: f32,      // fade down speed, e.g. 50 ms
    pub release_ms: f32,     // fade back up speed, e.g. 400 ms
}

impl Default for AudioDucking {
    fn default() -> Self {
        Self {
            enabled: true,
            duck_amount_db: -14.0,
            threshold_lufs: -28.0,
            attack_ms: 60.0,
            release_ms: 350.0,
        }
    }
}

/// Dynamic Speech Enhancer (Noise Suppression + EQ + Compressor).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SpeechEnhancer {
    pub denoise_amount: f32,   // 0.0 to 1.0 (noise gate intensity)
    pub de_esser_amount: f32,  // 0.0 to 1.0 (sibilance reduction)
    pub clarity_boost_db: f32, // high-mid presence boost (2-4 kHz)
    pub bass_warmth_db: f32,   // proximity effect warmth (100-200 Hz)
}

impl Default for SpeechEnhancer {
    fn default() -> Self {
        Self {
            denoise_amount: 0.5,
            de_esser_amount: 0.4,
            clarity_boost_db: 2.5,
            bass_warmth_db: 1.5,
        }
    }
}

/// Master Audio Chain Configuration.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AudioMasterChain {
    pub target_standard: Option<LoudnessStandard>,
    pub master_gain_db: f32,
    pub ducking: AudioDucking,
    pub speech_enhancer: SpeechEnhancer,
    pub limiter_ceiling_db: f32, // e.g. -1.0 dB true peak
}

impl AudioMasterChain {
    pub fn for_youtube() -> Self {
        Self {
            target_standard: Some(LoudnessStandard::StreamingYouTube),
            master_gain_db: 0.0,
            ducking: AudioDucking::default(),
            speech_enhancer: SpeechEnhancer::default(),
            limiter_ceiling_db: -1.0,
        }
    }
}
