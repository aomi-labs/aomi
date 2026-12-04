import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { traceIcon } from "./trace-icons";

const mark = (key: string, badge?: string) => {
  const Icon = traceIcon(key, undefined, badge);
  return render(
    <Icon className="size-4" />,
  ).container.querySelector<HTMLElement>("[data-token-mark]");
};

describe("token icon keys", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("draws every token's mark from the icon route, framed like a package mark", () => {
    for (const [key, url] of [
      ["token:usdc", "/api/tokens/usdc/icon"],
      ["token:jup", "/api/tokens/jup/icon"],
      // A token from a live release: release-bound id.
      ["token:usdc-r0123456789ab", "/api/tokens/usdc-r0123456789ab/icon"],
    ]) {
      const icon = mark(key!);
      expect(icon?.dataset.tokenMark).toBe(url);
      expect(icon).toHaveClass("size-4");
      expect(icon).not.toHaveClass("rounded-full");
      expect(icon?.dataset.tokenBadge).toBeUndefined();
    }
  });

  it("puts a derivative's source in the corner: a bridge token or a protocol package", () => {
    const bridged = mark("token:usdc", "token:usdc-e");
    expect(bridged?.dataset.tokenMark).toBe("/api/tokens/usdc/icon");
    expect(bridged?.dataset.tokenBadge).toBe("/api/tokens/usdc-e/icon");
    const receipt = mark("token:usdc", "package:aomi/aave");
    expect(receipt?.dataset.tokenBadge).toBe("/api/packages/aomi%2Faave/icon");
    // A badge key that names no mark draws the token alone.
    expect(mark("token:usdc", "glyph:bridge")?.dataset.tokenBadge).toBe(
      undefined,
    );
  });

  it("draws the plain ring for token:generic and for a token whose icon fails", async () => {
    expect(mark("token:generic")?.dataset.tokenMark).toBe("default");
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
    const Icon = traceIcon("token:not-a-token");
    const { container } = render(<Icon className="size-4" />);
    await waitFor(() =>
      expect(
        container.querySelector<HTMLElement>("[data-token-mark]")?.dataset
          .tokenMark,
      ).toBe("default"),
    );
  });
});
