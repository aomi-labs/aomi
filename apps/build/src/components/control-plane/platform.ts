/**
 * The selected deployment platform.
 *
 * Partner scope travels in `?platform=`, which is correct for a page but not
 * for the shell: the sidebar, command palette, and back links are static, so
 * the first click on any of them would drop the param and silently return a
 * partner developer to Community. The selection is therefore also persisted
 * here and re-attached to the routes that understand it.
 *
 */
const STORAGE_KEY = "aomi_build_platform";

export function readPlatform(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY)?.trim() || null;
  } catch {
    return null;
  }
}

export function writePlatform(platform: string | null) {
  if (typeof window === "undefined") return;
  try {
    const value = platform?.trim();
    if (value) window.localStorage.setItem(STORAGE_KEY, value);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked or full; never let that break navigation.
  }
}
