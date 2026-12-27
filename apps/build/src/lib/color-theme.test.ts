import { describe, expect, it, vi } from "vitest";

import {
  readColorTheme,
  readThemeChoice,
  resolveColorTheme,
  saveColorTheme,
  subscribeColorTheme,
} from "./color-theme";

describe("resolveColorTheme", () => {
  it("keeps an explicit saved theme", () => {
    expect(resolveColorTheme("light", true)).toBe("light");
    expect(resolveColorTheme("dark", false)).toBe("dark");
  });

  it("falls back to the system preference", () => {
    expect(resolveColorTheme(null, true)).toBe("dark");
    expect(resolveColorTheme("invalid", false)).toBe("light");
  });
});

it("keeps a pick, and follows the device again on System", () => {
  let dark = true;
  let deviceChanged = () => {};
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return dark;
    },
    addEventListener: (_: string, listener: () => void) => {
      deviceChanged = listener;
    },
    removeEventListener: () => {},
  }));
  const stop = subscribeColorTheme(() => {});

  saveColorTheme("light");
  deviceChanged();
  expect([readThemeChoice(), readColorTheme()]).toEqual(["light", "light"]);

  saveColorTheme("system");
  expect([readThemeChoice(), readColorTheme()]).toEqual(["system", "dark"]);
  dark = false;
  deviceChanged();
  expect([readThemeChoice(), readColorTheme()]).toEqual(["system", "light"]);
  stop();
  vi.unstubAllGlobals();
});
