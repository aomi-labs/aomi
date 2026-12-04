import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CoinIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";
import { traceIcon } from "./trace-icons";

const mark = (key: string) => {
  const Icon = traceIcon(key);
  return render(<Icon className="size-4" />).container;
};

describe("token icon keys", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("masks a known EVM and a known SPL token from the host's icon route", () => {
    for (const [key, url] of [
      ["token:usdc", "/api/tokens/usdc/icon"],
      ["token:jup", "/api/tokens/jup/icon"],
      // A token from a live release other than the snapshot's: release-bound id.
      ["token:usdc-r0123456789ab", "/api/tokens/usdc-r0123456789ab/icon"],
    ]) {
      const icon = mark(key!).querySelector<HTMLElement>("[data-package-icon]");
      expect(icon?.dataset.packageIcon).toBe(url);
      expect(icon).toHaveClass("bg-current");
    }
  });

  it("draws the default coin for token:default and for a token with no icon", async () => {
    expect(hasIcon(mark("token:default"), CoinIcon)).toBe(true);
    // The host answers 404 for an unknown token: the image fails to load.
    vi.stubGlobal(
      "Image",
      class {
        onerror: (() => void) | null = null;
        set src(_url: string) {
          queueMicrotask(() => this.onerror?.());
        }
      },
    );
    const unknown = mark("token:not-a-token");
    await waitFor(() => expect(hasIcon(unknown, CoinIcon)).toBe(true));
    expect(unknown.querySelector("[data-package-icon]")).toBeNull();
  });
});
