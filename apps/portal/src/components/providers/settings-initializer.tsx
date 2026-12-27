import { useEffect } from "react";
import { useSettings } from "@aomi-labs/widget/host-composition";

const THEME_KEY = "aomi:theme";

/** Runs in the head, so the first frame already has the theme this page showed
 * last. Only a choice that differs from the system is stored. */
export const THEME_SCRIPT = `(() => {
  let theme = null;
  try { theme = localStorage.getItem("${THEME_KEY}"); } catch {}
  const dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle("dark", dark);
})();`;

// Client boundary that runs `useSettings()` at the app root so persisted user
// settings (theme/colorMode) load and apply. Account display data belongs to
// the frame's runtime cache, whose principal boundary owns its lifetime.
export function SettingsInitializer({
  children,
}: {
  children: React.ReactNode;
}) {
  useSettings();

  // The phone's status bar and the home-screen app's chrome take the page's
  // theme colour. Keep it on the theme the app shows, not the system's.
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      const dark = root.classList.contains("dark");
      try {
        if (dark === window.matchMedia("(prefers-color-scheme: dark)").matches)
          localStorage.removeItem(THEME_KEY);
        else localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
      } catch {
        // Storage may be off; the next load then starts from the system.
      }
      const color = dark ? "#09090b" : "#ffffff";
      document
        .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
        .forEach((meta) => {
          meta.removeAttribute("media");
          meta.content = color;
        });
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return <>{children}</>;
}
