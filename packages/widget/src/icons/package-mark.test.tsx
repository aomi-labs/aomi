import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PackageMark, PackageTile } from "./package-mark";
import { FlowArrowIcon, PackageIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";
import { WidgetStorageProvider } from "@/lib/widget-storage";

const URL = "/api/packages/aomi%2Fdefillama/icon";

describe("PackageMark", () => {
  it("draws icon_url as a mask in currentColor, never as an image", () => {
    const { container } = render(<PackageMark iconUrl={URL} />);
    const mark = container.querySelector<HTMLElement>("[data-package-icon]")!;
    expect(mark.dataset.packageIcon).toBe(URL);
    // A mask has no size of its own: without one it is invisible.
    expect(mark).toHaveClass("bg-current", "size-4");
    expect(mark.getAttribute("style")).toContain(`url("${URL}")`);
    expect(container.querySelector("img")).toBeNull();
  });

  it("uses the sidebar glyph even when Workflows has a hosted icon", () => {
    const props = {
      id: "aomi/workflows",
      iconUrl: "/api/packages/aomi%2Fworkflows/icon",
    };
    const { container } = render(
      <>
        <FlowArrowIcon />
        <PackageMark {...props} />
        <PackageTile {...props} />
      </>,
    );
    const icons = container.querySelectorAll("svg");
    expect(icons).toHaveLength(3);
    expect(icons[1]!.innerHTML).toBe(icons[0]!.innerHTML);
    expect(icons[2]!.innerHTML).toBe(icons[0]!.innerHTML);
    expect(container.querySelector("[data-package-icon]")).toBeNull();
  });

  it("shows the generic package icon without an icon_url", () => {
    const { container } = render(<PackageMark iconUrl={null} />);
    expect(hasIcon(container, PackageIcon)).toBe(true);
    expect(container.querySelector("[data-package-icon]")).toBeNull();
  });

  describe("in a widget embedded on another origin", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("retries a transient error on remount and ignores stale errors", () => {
      const probes: { onerror: null | (() => void) }[] = [];
      vi.stubGlobal(
        "Image",
        class {
          onerror = null;
          constructor() {
            probes.push(this);
          }
        },
      );
      const first = render(<PackageMark iconUrl={URL} />);
      act(() => probes[0]!.onerror!());
      expect(first.container.querySelector("[data-package-icon]")).toBeNull();
      first.unmount();
      const retry = render(<PackageMark iconUrl={URL} />);
      expect(retry.container.querySelector("[data-package-icon]")).toBeTruthy();
      retry.rerender(<PackageMark iconUrl="/new.svg" />);
      expect(probes[1]!.onerror).toBeNull();
    });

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
