import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { traceIcon } from "./trace-icons";

const coin = (key: string) => {
  const Icon = traceIcon(key);
  return render(
    <Icon className="size-4" />,
  ).container.querySelector<HTMLElement>("[data-token-coin]");
};

describe("token icon keys", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("draws every token as the same round coin with its mark from the icon route", () => {
    for (const [key, url] of [
      ["token:usdc", "/api/tokens/usdc/icon"],
      ["token:jup", "/api/tokens/jup/icon"],
      // A token from a live release: release-bound id.
      ["token:usdc-r0123456789ab", "/api/tokens/usdc-r0123456789ab/icon"],
    ]) {
      const icon = coin(key!);
      expect(icon?.dataset.tokenCoin).toBe(url);
      expect(icon).toHaveClass("rounded-full", "bg-current", "size-4");
    }
  });

  it("draws the generic coin for token:default and for a token whose icon fails", async () => {
    expect(coin("token:default")?.dataset.tokenCoin).toBe("generic");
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
        container.querySelector<HTMLElement>("[data-token-coin]")?.dataset
          .tokenCoin,
      ).toBe("generic"),
    );
  });
});
