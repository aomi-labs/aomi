import { MoonIcon, SunIcon } from "@aomi-labs/widget/icons";
import { useSyncExternalStore } from "react";

import {
  readColorTheme,
  saveColorTheme,
  type ColorTheme,
} from "@/lib/color-theme";

function subscribe(listener: () => void) {
  window.addEventListener("aomi-build-theme", listener);
  return () => window.removeEventListener("aomi-build-theme", listener);
}

export function useColorTheme() {
  return useSyncExternalStore<ColorTheme | null>(
    subscribe,
    readColorTheme,
    () => null,
  );
}

export function ColorThemeToggle({ className }: { className?: string }) {
  const theme = useColorTheme();
  const nextTheme = theme === "dark" ? "light" : "dark";
  const label = theme ? `Switch to ${nextTheme} mode` : "Toggle color theme";

  return (
    <button
      type="button"
      onClick={() => saveColorTheme(nextTheme)}
      aria-label={label}
      title={label}
      className={`inline-flex size-8 items-center justify-center rounded-full hover:bg-aomi-hover ${className ?? ""}`}
    >
      <SunIcon className="hidden dark:block" aria-hidden />
      <MoonIcon className="dark:hidden" aria-hidden />
    </button>
  );
}
