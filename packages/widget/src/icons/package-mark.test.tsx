import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PackageMark, PackageTile } from "./package-mark";
import { PackageIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";
import { WidgetStorageProvider } from "@/lib/widget-storage";

const URL = "/api/packages/aomi%2Fdefillama/icon";

describe("PackageMark", () => {
  it("draws icon_url as a mask in currentColor, never as an image", () => {
    const { container } = render(
      <PackageMark iconUrl={URL} className="size-3.5" />,
    );
    const mark = container.querySelector<HTMLElement>("[data-package-icon]")!;
    expect(mark.dataset.packageIcon).toBe(URL);
    expect(mark).toHaveClass("bg-current");
    expect(mark.className).not.toMatch(/\btext-aomi-/);
    expect(mark.className).toContain("size-3.5");
    expect(mark.getAttribute("style")).toContain(`url("${URL}")`);
    expect(container.querySelector("img")).toBeNull();
  });

  it("takes the colour its caller gives it", () => {
    const { container } = render(
      <PackageMark iconUrl={URL} className="text-aomi-fg/80" />,
    );
    const mark = container.querySelector<HTMLElement>("[data-package-icon]")!;
    expect(mark).toHaveClass("bg-current", "text-aomi-fg/80");
    const glyph = render(
      <PackageMark iconUrl={null} className="text-aomi-fg/80" />,
    ).container.querySelector("svg")!;
    expect(hasIcon(glyph, PackageIcon)).toBe(true);
    expect(glyph).toHaveClass("text-aomi-fg/80");
  });

  it("shows the generic package icon without an icon_url", () => {
    const { container } = render(<PackageMark iconUrl={null} />);
    expect(hasIcon(container, PackageIcon)).toBe(true);
    expect(container.querySelector("[data-package-icon]")).toBeNull();
  });

  it("stands without a tile, with its icon or the package glyph", () => {
    const row = render(<PackageTile iconUrl={URL} />).container;
    expect(row.firstElementChild).toHaveClass(
      "size-8",
      "text-aomi-accent-strong",
    );
    expect(row.firstElementChild).not.toHaveClass("border");
    expect(row.querySelector("[data-package-icon]")).toHaveClass("size-6");
    const plain = render(<PackageTile iconUrl={null} />).container;
    expect(plain.firstElementChild).not.toHaveClass("bg-aomi-accent-subtle");
    expect(hasIcon(plain, PackageIcon)).toBe(true);
    const detail = render(
      <PackageTile iconUrl={URL} size="detail" />,
    ).container;
    expect(detail.firstElementChild).toHaveClass("size-12");
    expect(detail.querySelector("[data-package-icon]")).toHaveClass("size-10");
  });

  describe("in a widget embedded on another origin", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("loads a host icon path from the configured Aomi origin, in CORS mode", () => {
      const probes: { src: string; crossOrigin: string | null }[] = [];
      vi.stubGlobal(
        "Image",
        class {
          crossOrigin: string | null = null;
          onerror: (() => void) | null = null;
          set src(value: string) {
            probes.push({ src: value, crossOrigin: this.crossOrigin });
          }
        },
      );
      const { container } = render(
        <WidgetStorageProvider scope={{ backendUrl: "https://api.aomi.test" }}>
          <PackageMark iconUrl={URL} />
          <PackageTile iconUrl="https://cdn.example/icon.svg" />
        </WidgetStorageProvider>,
      );
      const [mark, tile] = container.querySelectorAll<HTMLElement>(
        "[data-package-icon]",
      );
      expect(mark!.dataset.packageIcon).toBe(`https://api.aomi.test${URL}`);
      expect(mark!.getAttribute("style")).toContain(
        `url("https://api.aomi.test${URL}")`,
      );
      // An absolute icon_url is used as given.
      expect(tile!.dataset.packageIcon).toBe("https://cdn.example/icon.svg");
      // The probe loads as the mask does, so a host without CORS falls back.
      expect(probes).toContainEqual({
        src: `https://api.aomi.test${URL}`,
        crossOrigin: "anonymous",
      });
    });
  });
});
