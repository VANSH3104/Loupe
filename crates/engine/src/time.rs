//! Exact media time math: integer ticks eliminating audio/video drift.
//! Ported directly from FilmCraft's 254,016,000,000 ticks/sec timebase.

use serde::{Deserialize, Serialize};
use std::fmt;
use std::ops::{Add, AddAssign, Div, Mul, Sub, SubAssign};

/// FilmCraft exact integer ticks per second.
/// 254,016,000,000 divides cleanly by 23.976, 24, 25, 29.97, 30, 50, 59.94, 60 fps
/// and 44,100 / 48,000 / 96,000 Hz audio sample rates.
pub const TICKS_PER_SECOND: i64 = 254_016_000_000;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct Tick(pub i64);

impl Tick {
    pub const ZERO: Tick = Tick(0);

    pub fn from_seconds(secs: f64) -> Self {
        Tick((secs * TICKS_PER_SECOND as f64).round() as i64)
    }

    pub fn to_seconds(self) -> f64 {
        self.0 as f64 / TICKS_PER_SECOND as f64
    }

    pub fn from_frames(frames: i64, fps_num: i64, fps_den: i64) -> Self {
        let ticks_per_frame = (TICKS_PER_SECOND * fps_den) / fps_num;
        Tick(frames * ticks_per_frame)
    }

    pub fn to_frames(self, fps_num: i64, fps_den: i64) -> i64 {
        let ticks_per_frame = (TICKS_PER_SECOND * fps_den) / fps_num;
        self.0 / ticks_per_frame
    }
}

impl Add for Tick {
    type Output = Tick;
    fn add(self, o: Tick) -> Tick {
        Tick(self.0 + o.0)
    }
}

impl AddAssign for Tick {
    fn add_assign(&mut self, o: Tick) {
        self.0 += o.0;
    }
}

impl Sub for Tick {
    type Output = Tick;
    fn sub(self, o: Tick) -> Tick {
        Tick(self.0 - o.0)
    }
}

impl SubAssign for Tick {
    fn sub_assign(&mut self, o: Tick) {
        self.0 -= o.0;
    }
}

impl Mul<i64> for Tick {
    type Output = Tick;
    fn mul(self, o: i64) -> Tick {
        Tick(self.0 * o)
    }
}

impl Div<i64> for Tick {
    type Output = Tick;
    fn div(self, o: i64) -> Tick {
        Tick(self.0 / o)
    }
}

impl fmt::Display for Tick {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let total_secs = self.to_seconds();
        let mins = (total_secs / 60.0).floor() as i64;
        let secs = total_secs % 60.0;
        write!(f, "{:02}:{:05.2}", mins, secs)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct TimeRange {
    pub start: Tick,
    pub duration: Tick,
}

impl TimeRange {
    pub fn new(start: Tick, duration: Tick) -> Self {
        Self { start, duration }
    }

    pub fn from_seconds(start_secs: f64, dur_secs: f64) -> Self {
        Self {
            start: Tick::from_seconds(start_secs),
            duration: Tick::from_seconds(dur_secs),
        }
    }

    pub fn end(&self) -> Tick {
        self.start + self.duration
    }

    pub fn contains(&self, t: Tick) -> bool {
        t >= self.start && t < self.end()
    }

    pub fn overlaps(&self, o: &TimeRange) -> bool {
        self.start < o.end() && o.start < self.end()
    }
}
