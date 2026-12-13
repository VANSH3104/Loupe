type PlaybackTimeListener = (timeSec: number) => void;

let currentPlaybackTime = 0;
const listeners = new Set<PlaybackTimeListener>();

/**
 * High-frequency playback clock store for 60/120fps playhead, timecode,
 * and motion updates without triggering root React tree re-renders.
 */
export function getPlaybackTime(): number {
  return currentPlaybackTime;
}

export function setPlaybackTime(timeSec: number): void {
  const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  if (safeTime === currentPlaybackTime) return;
  currentPlaybackTime = safeTime;
  listeners.forEach((listener) => listener(safeTime));
}

export function subscribePlaybackTime(listener: PlaybackTimeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
