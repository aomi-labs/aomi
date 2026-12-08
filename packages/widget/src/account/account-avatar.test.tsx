import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccountAvatar } from "./account-avatar";
import { UserIcon } from "@/icons/ui-icons";
import { glyph } from "@/test/icon-glyph";

const render = (seed: string, size?: number) =>
  renderToStaticMarkup(<AccountAvatar seed={seed} size={size} />);

describe("AccountAvatar", () => {
  it("is deterministic and distinguishes account ids", () => {
    expect(render("account-a")).toBe(render("account-a"));
    expect(render("account-a")).not.toBe(render("account-b"));
    expect(
      new Set(Array.from({ length: 16 }, (_, i) => render(`account-${i}`)))
        .size,
    ).toBe(16);
  });

  it("draws a mirrored pattern with at least one tile on each side", () => {
    for (let i = 0; i < 64; i++) {
      const markup = render(`account-${i}`);
      const xs = [...markup.matchAll(/<rect x="([\d.]+)"/g)].map((m) =>
        Number(m[1]),
      );
      const left = xs.filter((x) => x < 15).length;
      const right = xs.filter((x) => x > 25).length;
      expect(left).toBeGreaterThan(0);
      expect(left).toBe(right);
    }
  });

  it("always fills seven to nine tiles with the top and bottom rows in use", () => {
    for (let i = 0; i < 256; i++) {
      const markup = render(`account-${i}`);
      const ys = [...markup.matchAll(/<rect x="[\d.]+" y="([\d.]+)"/g)].map(
        (m) => Number(m[1]),
      );
      expect(ys.length).toBeGreaterThanOrEqual(7);
      expect(ys.length).toBeLessThanOrEqual(9);
      // Tiles reach both the top and the bottom row.
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(15);
    }
  });

  it("uses the same geometry at every size", () => {
    const shape = (size: number) =>
      render("guest-session", size)
        .replace(`width="${size}" height="${size}"`, "")
        .replace(/ style="[^"]*"/, "");
    expect(shape(16)).toBe(shape(40));
  });

  it("takes its corners from the radius tokens, like the tiles beside it", () => {
    const radius = (markup: string) =>
      markup.match(/border-radius:([^;"]+)/)?.[1];
    for (const [size, token] of [
      [16, "chip"],
      [20, "chip"],
      [28, "control"],
      [30, "control"],
      [36, "control"],
    ] as const) {
      const corners = `var(--aomi-radius-${token})`;
      expect(radius(render("account-a", size))).toBe(corners);
      expect(radius(renderToStaticMarkup(<AccountAvatar size={size} />))).toBe(
        corners,
      );
    }
    expect(render("account-a", 30)).not.toMatch(/\brx="(?!2")/);
  });

  it("keeps the neutral icon when no account or guest id exists", () => {
    const markup = renderToStaticMarkup(<AccountAvatar size={32} />);
    expect(markup).not.toContain("data-account-avatar");
    expect(markup).toContain(glyph(UserIcon));
    expect(markup).toContain("width:32px;height:32px");
  });
});
