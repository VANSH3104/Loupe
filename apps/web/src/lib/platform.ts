/**
 * Cross-platform detection and OS-specific integration utilities.
 * Supports Web, macOS (Darwin), Windows (Win32), and Linux.
 */

export type Platform = "macos" | "windows" | "linux" | "web";

export function getPlatform(): Platform {
  if (typeof window === "undefined") return "web";

  // Check userAgent / navigator platform
  const ua = window.navigator.userAgent.toLowerCase();
  const plat = (window.navigator as any).userAgentData?.platform?.toLowerCase() || window.navigator.platform?.toLowerCase() || "";

  if (plat.includes("mac") || ua.includes("macintosh") || ua.includes("mac os x")) {
    return "macos";
  }
  if (plat.includes("win") || ua.includes("windows")) {
    return "windows";
  }
  if (plat.includes("linux") || ua.includes("linux")) {
    return "linux";
  }
  return "web";
}

export const isMacOS = typeof window !== "undefined" && getPlatform() === "macos";
export const isWindows = typeof window !== "undefined" && getPlatform() === "windows";

/**
 * Returns OS modifier key symbol ("⌘" on macOS, "Ctrl" on Windows/Linux)
 */
export function getModifierKey(): string {
  return isMacOS ? "⌘" : "Ctrl";
}

/**
 * Checks if modifier key is pressed (Meta on Mac, Control on Windows/Linux)
 */
export function isModifierPressed(e: KeyboardEvent | React.KeyboardEvent): boolean {
  return isMacOS ? e.metaKey : e.ctrlKey;
}
