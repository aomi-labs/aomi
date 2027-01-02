import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Display } from "@aomi-labs/client";
import { KeyIcon, ScrollIcon, StackIcon, WrenchIcon } from "@/icons/ui-icons";
import { RabbyIcon } from "@/icons/wallet-icons";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { glyph } from "@/test/icon-glyph";
import { traceIcon } from "./trace-icons";

const mark = (key: string, badge?: string) => {
  const Icon = traceIcon(key, undefined, { badge });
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
    // A 40% badge with a ~1px ring cut keeps the main mark readable at 14px.
    const [main, badge] =
      bridged!.querySelectorAll<HTMLElement>(":scope > span");
    expect(badge!.style.width).toBe("40%");
    expect(main!.style.maskImage).toContain("27% 27% at 80% 80%");
    const receipt = mark("token:usdc", "package:aomi/aave");
    expect(receipt?.dataset.tokenBadge).toBe("/api/packages/aomi%2Faave/icon");
    // A badge key that names no mark draws the token alone.
    expect(mark("token:usdc", "glyph:bridge")?.dataset.tokenBadge).toBe(
      undefined,
    );
  });

  it("draws an unknown token as a neutral disc with the first two characters of its symbol", async () => {
    const generic = (symbol?: string) => {
      const Icon = traceIcon("token:generic", undefined, { symbol });
      return render(<Icon className="size-4" />).container.querySelector(
        "[data-token-mark]",
      );
    };
    const abasusdc = generic("aBasUSDC");
    expect(abasusdc?.getAttribute("data-token-mark")).toBe("generic");
    expect(abasusdc).toHaveClass("size-4");
    expect(abasusdc?.getAttribute("data-token-symbol")).toBe("aB");
    expect(generic()?.getAttribute("data-token-symbol")).toBe("?");
    // A token whose icon fails to load (the host's 404) draws the same disc.
    vi.stubGlobal(
      "Image",
      class {
        onerror: (() => void) | null = null;
        set src(_url: string) {
          queueMicrotask(() => this.onerror?.());
        }
      },
    );
    const Icon = traceIcon("token:not-a-token", undefined, { symbol: "NAT" });
    const { container } = render(<Icon className="size-4" />);
    await waitFor(() =>
      expect(
        container
          .querySelector("[data-token-mark]")
          ?.getAttribute("data-token-symbol"),
      ).toBe("NA"),
    );
  });
});

describe("kind-of-action glyphs", () => {
  it("draws a wallet key as its provider's logo", () => {
    expect(glyph(traceIcon("wallet:rabby"))).toBe(glyph(RabbyIcon));
    // The server's key for an agent wallet: the Aomi mark, as in the picker.
    expect(glyph(traceIcon("wallet:agent"))).toBe(
      glyph(traceIcon(`wallet:${AGENT_WALLET}`)),
    );
    expect(glyph(traceIcon("skill:rules"))).toBe(glyph(ScrollIcon));
  });

  it("uses the contract read icon for raw address chips", () => {
    expect(glyph(traceIcon("glyph:address"))).toBe(
      glyph(traceIcon("glyph:contract-read")),
    );
  });

  it("draws a transaction count with the sidebar's transaction mark", () => {
    expect(glyph(traceIcon("glyph:receipt"))).toBe(glyph(StackIcon));
  });

  it("draws prepared and staged alike, and keeps the pile for counts", () => {
    const prepared = glyph(traceIcon("glyph:prepare"));
    expect(glyph(traceIcon("glyph:stage"))).toBe(prepared);
    expect(prepared).not.toBe(glyph(StackIcon));
    expect(glyph(traceIcon("glyph:approve"))).toBe(glyph(KeyIcon));
  });

  it("draws its own glyph for every kind of action the host sends", () => {
    const kinds: Display["icon"][] = [
      "glyph:contract-read",
      "glyph:coins",
      "glyph:search",
      "glyph:quote",
      "glyph:prepare",
      "glyph:simulate",
      "glyph:sign",
      "glyph:approve",
      "glyph:package",
      "glyph:globe",
      "glyph:wallet",
      "glyph:clock",
      "glyph:agent",
      "glyph:network",
      "glyph:prohibit",
    ];
    const shapes = kinds.map((kind) => glyph(traceIcon(kind)));
    expect(shapes).not.toContain(glyph(WrenchIcon));
    expect(new Set(shapes).size).toBe(kinds.length);
  });

  it("draws its own glyph for every name a package may lead its read or mark a tag with", () => {
    const names = [
      "search",
      "price",
      "yield",
      "protocol",
      "chart",
      "vault",
      "market",
      "order",
    ];
    const shapes = names.map((name) => glyph(traceIcon(`glyph:${name}`)));
    expect(shapes).not.toContain(glyph(WrenchIcon));
    expect(shapes).not.toContain(glyph(traceIcon("glyph:quote")));
    expect(new Set(shapes).size).toBe(names.length);
  });
});
