import { useState, useEffect } from "react";

/**
 * Cross-platform detection and OS-specific integration utilities.
 * Supports Web, macOS (Darwin), Windows (Win32), and Linux.
 */

export type Platform = "macos" | "windows" | "linux" | "web";

export function checkIsMacOS(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  const plat =
    (window.navigator as any).userAgentData?.platform ||
    window.navigator.platform ||
    "";
  return /Mac|iPhone|iPod|iPad/i.test(ua) || /Mac/i.test(plat);
}

export function getPlatform(): Platform {
  if (typeof window === "undefined") return "web";

  if (checkIsMacOS()) {
    return "macos";
  }

  const ua = window.navigator.userAgent.toLowerCase();
  const plat =
    (window.navigator as any).userAgentData?.platform?.toLowerCase() ||
    window.navigator.platform?.toLowerCase() ||
    "";

  if (plat.includes("win") || ua.includes("windows")) {
    return "windows";
  }
  if (plat.includes("linux") || ua.includes("linux")) {
    return "linux";
  }
  return "web";
}

export const isMacOS = typeof window !== "undefined" && checkIsMacOS();
export const isWindows = typeof window !== "undefined" && getPlatform() === "windows";

export function useIsMacOS(): boolean {
  const [isMac, setIsMac] = useState(false);

  useEffect(() => {
    setIsMac(checkIsMacOS());
  }, []);

  return isMac;
}

export function isDesktopApp(): boolean {
  return typeof window !== "undefined" && Boolean((window as any).__TAURI_INTERNALS__);
}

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
