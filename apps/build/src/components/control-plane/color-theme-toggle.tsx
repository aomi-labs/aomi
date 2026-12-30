import { MoonIcon, SunIcon } from "@aomi-labs/widget/icons";
import { useSyncExternalStore } from "react";

import {
  readColorTheme,
  saveColorTheme,
  subscribeColorTheme,
  type ColorTheme,
} from "@/lib/color-theme";

function useColorTheme() {
  return useSyncExternalStore<ColorTheme | null>(
    subscribeColorTheme,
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
      className={className}
    >
      <SunIcon className="hidden dark:block" aria-hidden />
      <MoonIcon className="dark:hidden" aria-hidden />
    </button>
  );
}
