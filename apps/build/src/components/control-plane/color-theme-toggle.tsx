import { cn } from "@aomi-labs/widget";
import { aomiButton } from "@aomi-labs/widget/controls";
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
      className={cn(
        aomiButton({ size: "icon", variant: "ghost" }),
        "hover:bg-aomi-hover text-inherit",
        className,
      )}
    >
      <SunIcon className="hidden size-[1em] dark:block" aria-hidden />
      <MoonIcon className="size-[1em] dark:hidden" aria-hidden />
    </button>
  );
}
