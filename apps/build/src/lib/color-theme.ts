export const COLOR_THEME_STORAGE_KEY = "aomi-build-color-theme";

export type ColorTheme = "light" | "dark";
/** What the builder picked; "system" follows the device. */
export type ThemeChoice = ColorTheme | "system";

const CHANGED = "aomi-build-theme";

export function resolveColorTheme(
  storedTheme: string | null,
  prefersDark: boolean,
): ColorTheme {
  if (storedTheme === "light" || storedTheme === "dark") return storedTheme;
  return prefersDark ? "dark" : "light";
}

export function applyColorTheme(theme: ColorTheme) {
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  root.classList.add(theme);
  root.dataset.theme = theme;
}

export function readColorTheme(): ColorTheme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function readThemeChoice(): ThemeChoice {
  try {
    const stored = window.localStorage.getItem(COLOR_THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Storage is unavailable: nothing was picked.
  }
  return "system";
}

export function saveColorTheme(choice: ThemeChoice) {
  applyColorTheme(resolveColorTheme(choice, prefersDark()?.matches ?? false));
  try {
    if (choice === "system")
      window.localStorage.removeItem(COLOR_THEME_STORAGE_KEY);
    else window.localStorage.setItem(COLOR_THEME_STORAGE_KEY, choice);
  } catch {
    // The applied theme should still work when storage is unavailable.
  }
  window.dispatchEvent(new Event(CHANGED));
}

const prefersDark = () => window.matchMedia?.("(prefers-color-scheme: dark)");

/** Hears a pick in this tab, and the device's own change while "system" is on. */
export function subscribeColorTheme(listener: () => void) {
  const device = prefersDark();
  const follow = () => {
    if (readThemeChoice() === "system") saveColorTheme("system");
  };
  window.addEventListener(CHANGED, listener);
  device?.addEventListener?.("change", follow);
  return () => {
    window.removeEventListener(CHANGED, listener);
    device?.removeEventListener?.("change", follow);
  };
}

export const COLOR_THEME_INIT_SCRIPT = `(() => {
  const root = document.documentElement;
  let stored = null;
  try { stored = window.localStorage.getItem(${JSON.stringify(COLOR_THEME_STORAGE_KEY)}); } catch {}
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const theme = stored === "light" || stored === "dark" ? stored : prefersDark ? "dark" : "light";
  root.classList.remove("light", "dark");
  root.classList.add(theme);
  root.dataset.theme = theme;
})();`;
