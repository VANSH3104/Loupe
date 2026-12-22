export type SoundGroupId =
  | "transition-emphasis"
  | "ui-motion-feedback"
  | "device-texture"
  | "reaction-mood"
  | "music";

export interface SoundAsset {
  id: string;
  name: string;
  group: SoundGroupId;
  seconds: number;
  url: string;
  popular: boolean;
  tags: string[];
}

export const SOUND_GROUPS: Array<{ id: SoundGroupId | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "transition-emphasis", label: "Transitions" },
  { id: "ui-motion-feedback", label: "UI & Motion" },
  { id: "device-texture", label: "Device" },
  { id: "reaction-mood", label: "Reactions" },
  { id: "music", label: "Music" },
];

export const BUILTIN_SOUND_LIBRARY: SoundAsset[] = [
  // Transitions & Emphasis
  { id: "simple-whoosh", name: "Simple Whoosh", group: "transition-emphasis", seconds: 1.29, url: "/assets/sound-effects/simple-whoosh.mp3", popular: true, tags: ["whoosh", "swoosh", "transition", "swipe", "cut"] },
  { id: "deep-short-whoosh", name: "Deep Short Whoosh", group: "transition-emphasis", seconds: 1.31, url: "/assets/sound-effects/deep-short-whoosh.mp3", popular: false, tags: ["whoosh", "deep", "transition", "heavy"] },
  { id: "airy-short-whoosh", name: "Airy Short Whoosh", group: "transition-emphasis", seconds: 0.76, url: "/assets/sound-effects/airy-short-whoosh.mp3", popular: true, tags: ["whoosh", "air", "light", "text", "card"] },
  { id: "soft-air-whoosh", name: "Soft Air Whoosh", group: "transition-emphasis", seconds: 0.65, url: "/assets/sound-effects/soft-air-whoosh.mp3", popular: true, tags: ["whoosh", "soft", "subtle", "slide"] },
  { id: "deep-impact-hit", name: "Deep Impact Hit", group: "transition-emphasis", seconds: 1.1, url: "/assets/sound-effects/deep-impact-hit.mp3", popular: true, tags: ["impact", "hit", "bass", "drop", "title"] },
  { id: "sharp-bass-riser", name: "Sharp Bass Riser", group: "transition-emphasis", seconds: 0.89, url: "/assets/sound-effects/sharp-bass-riser.mp3", popular: true, tags: ["riser", "bass", "build", "drop"] },
  { id: "fast-suspense-riser", name: "Fast Suspense Riser", group: "transition-emphasis", seconds: 4.38, url: "/assets/sound-effects/fast-suspense-riser.mp3", popular: false, tags: ["riser", "suspense", "tension", "reveal"] },
  { id: "long-suspense-riser", name: "Long Suspense Riser", group: "transition-emphasis", seconds: 3.74, url: "/assets/sound-effects/long-suspense-riser.mp3", popular: false, tags: ["riser", "long", "build", "cinematic"] },
  { id: "short-drum-roll-sting", name: "Short Drum Roll Sting", group: "transition-emphasis", seconds: 0.7, url: "/assets/sound-effects/short-drum-roll-sting.mp3", popular: false, tags: ["drum", "sting", "reveal", "punch"] },
  { id: "record-scratch-stop", name: "Record Scratch Stop", group: "transition-emphasis", seconds: 0.64, url: "/assets/sound-effects/record-scratch-stop.mp3", popular: true, tags: ["scratch", "stop", "freeze", "comedy"] },
  { id: "record-scratch-rewind", name: "Record Scratch Rewind", group: "transition-emphasis", seconds: 1.45, url: "/assets/sound-effects/record-scratch-rewind.mp3", popular: false, tags: ["scratch", "rewind", "reverse", "cut"] },

  // UI & Motion Feedback
  { id: "crisp-ui-click", name: "Crisp UI Click", group: "ui-motion-feedback", seconds: 0.14, url: "/assets/sound-effects/crisp-ui-click.mp3", popular: true, tags: ["click", "ui", "button", "tap"] },
  { id: "mouse-click", name: "Mouse Click", group: "ui-motion-feedback", seconds: 0.2, url: "/assets/sound-effects/mouse-click.mp3", popular: true, tags: ["mouse", "click", "cursor", "tutorial"] },
  { id: "tiny-bubble-pop", name: "Tiny Bubble Pop", group: "ui-motion-feedback", seconds: 0.13, url: "/assets/sound-effects/tiny-bubble-pop.mp3", popular: true, tags: ["pop", "bubble", "caption", "badge"] },
  { id: "synthetic-bubble-pop", name: "Synthetic Bubble Pop", group: "ui-motion-feedback", seconds: 0.32, url: "/assets/sound-effects/synthetic-bubble-pop.mp3", popular: false, tags: ["pop", "ui", "appear"] },
  { id: "clean-ding", name: "Clean Ding", group: "ui-motion-feedback", seconds: 1.63, url: "/assets/sound-effects/clean-ding.mp3", popular: true, tags: ["ding", "bell", "highlight", "point"] },
  { id: "success-chime", name: "Success Chime", group: "ui-motion-feedback", seconds: 0.95, url: "/assets/sound-effects/success-chime.mp3", popular: false, tags: ["chime", "success", "complete"] },
  { id: "cash-register-success", name: "Cash Register Success", group: "ui-motion-feedback", seconds: 2.03, url: "/assets/sound-effects/cash-register-success.mp3", popular: false, tags: ["cash", "money", "cha-ching", "metric"] },
  { id: "new-notification-ping", name: "New Notification Ping", group: "ui-motion-feedback", seconds: 0.5, url: "/assets/sound-effects/new-notification-ping.mp3", popular: true, tags: ["notification", "ping", "alert"] },
  { id: "phone-notification-ping", name: "Phone Notification Ping", group: "ui-motion-feedback", seconds: 0.78, url: "/assets/sound-effects/phone-notification-ping.mp3", popular: false, tags: ["phone", "message", "ping"] },
  { id: "sent-message-ping", name: "Sent Message Ping", group: "ui-motion-feedback", seconds: 0.36, url: "/assets/sound-effects/sent-message-ping.mp3", popular: true, tags: ["message", "send", "chat"] },
  { id: "ui-pop-up-alert", name: "UI Pop-up Alert", group: "ui-motion-feedback", seconds: 0.38, url: "/assets/sound-effects/ui-pop-up-alert.mp3", popular: false, tags: ["popup", "alert", "card"] },
  { id: "video-call-ringtone", name: "Video Call Ringtone", group: "ui-motion-feedback", seconds: 3.44, url: "/assets/sound-effects/video-call-ringtone.mp3", popular: false, tags: ["call", "ringtone", "phone"] },
  { id: "censor-beep", name: "Censor Beep", group: "ui-motion-feedback", seconds: 0.75, url: "/assets/sound-effects/censor-beep.mp3", popular: true, tags: ["beep", "censor", "bleep"] },
  { id: "keyboard-typing-loop", name: "Keyboard Typing Loop", group: "ui-motion-feedback", seconds: 15.53, url: "/assets/sound-effects/keyboard-typing-loop.mp3", popular: false, tags: ["keyboard", "typing", "code", "terminal"] },
  { id: "slow-dell-keyboard-typing", name: "Slow Keyboard Typing", group: "ui-motion-feedback", seconds: 68.32, url: "/assets/sound-effects/slow-dell-keyboard-typing.mp3", popular: true, tags: ["keyboard", "typing", "slow", "ambient"] },

  // Device & Texture
  { id: "camera-shutter", name: "Camera Shutter", group: "device-texture", seconds: 0.42, url: "/assets/sound-effects/camera-shutter.mp3", popular: false, tags: ["camera", "shutter", "photo", "snapshot"] },
  { id: "vintage-camera-shutter", name: "Vintage Camera Shutter", group: "device-texture", seconds: 0.33, url: "/assets/sound-effects/vintage-camera-shutter.mp3", popular: false, tags: ["camera", "vintage", "film", "shutter"] },
  { id: "short-shutter-click", name: "Short Shutter Click", group: "device-texture", seconds: 0.19, url: "/assets/sound-effects/short-shutter-click.mp3", popular: true, tags: ["shutter", "click", "freeze"] },
  { id: "mechanical-clicking-loop", name: "Mechanical Clicking Loop", group: "device-texture", seconds: 2.9, url: "/assets/sound-effects/mechanical-clicking-loop.mp3", popular: false, tags: ["mechanical", "tick", "counter"] },
  { id: "gear-turn-click", name: "Gear Turn Click", group: "device-texture", seconds: 0.64, url: "/assets/sound-effects/gear-turn-click.mp3", popular: false, tags: ["gear", "dial", "click"] },
  { id: "light-clock-tick", name: "Light Clock Tick", group: "device-texture", seconds: 50.27, url: "/assets/sound-effects/light-clock-tick.mp3", popular: false, tags: ["clock", "tick", "countdown", "time"] },
  { id: "glitchy-tv-signal", name: "Glitchy TV Signal", group: "device-texture", seconds: 0.96, url: "/assets/sound-effects/glitchy-tv-signal.mp3", popular: false, tags: ["glitch", "tv", "static", "distortion"] },
  { id: "tv-switch-off-noise", name: "TV Switch Off", group: "device-texture", seconds: 0.2, url: "/assets/sound-effects/tv-switch-off-noise.mp3", popular: false, tags: ["tv", "off", "power", "outro"] },

  // Reaction & Mood
  { id: "vine-boom-impact", name: "Vine Boom Impact", group: "reaction-mood", seconds: 2.88, url: "/assets/sound-effects/vine-boom-impact.mp3", popular: true, tags: ["boom", "meme", "impact", "punchline"] },
  { id: "dramatic-thunder-roll", name: "Dramatic Thunder Roll", group: "reaction-mood", seconds: 8.14, url: "/assets/sound-effects/dramatic-thunder-roll.mp3", popular: false, tags: ["thunder", "dramatic", "weather", "cinematic"] },
  { id: "anime-wow-reaction", name: "Anime Wow Reaction", group: "reaction-mood", seconds: 3.71, url: "/assets/sound-effects/anime-wow-reaction.mp3", popular: true, tags: ["wow", "reaction", "surprise"] },
  { id: "awkward-crow-flyby", name: "Awkward Crow Flyby", group: "reaction-mood", seconds: 1.72, url: "/assets/sound-effects/awkward-crow-flyby.mp3", popular: false, tags: ["crow", "awkward", "silence", "comedy"] },
  { id: "sitcom-laugh-track", name: "Sitcom Laugh Track", group: "reaction-mood", seconds: 2.46, url: "/assets/sound-effects/sitcom-laugh-track.mp3", popular: false, tags: ["laugh", "comedy", "sitcom"] },

  // Background Music Tracks
  { id: "track-1", name: "Studio Bed 01 (Ambient)", group: "music", seconds: 30, url: "/assets/audio/track-1.mp3", popular: true, tags: ["music", "bgm", "ambient", "underscore"] },
  { id: "track-2", name: "Studio Bed 02 (Upbeat)", group: "music", seconds: 30, url: "/assets/audio/track-2.mp3", popular: true, tags: ["music", "bgm", "upbeat", "montage"] },
  { id: "track-3", name: "Studio Bed 03 (Cinematic)", group: "music", seconds: 30, url: "/assets/audio/track-3.mp3", popular: false, tags: ["music", "bgm", "cinematic", "score"] },
];
