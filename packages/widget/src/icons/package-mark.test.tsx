import { act, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PackageMark, PackageTile, usePreloadMarks } from "./package-mark";
import { TokenIcon } from "./token-icon";
import { FlowArrowIcon, PackageIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";
import { WidgetStorageProvider } from "@/lib/widget-storage";

const URL = "/api/packages/aomi%2Fdefillama/icon";

type Probe = {
  src: string;
  crossOrigin: string | null;
  onload: () => void;
  onerror: () => void;
};

/** Downloads the test answers by hand. */
function stubImages() {
  const probes: Probe[] = [];
  vi.stubGlobal(
    "Image",
    class {
      constructor() {
        probes.push(this as unknown as Probe);
      }
    },
  );
  return probes;
}

afterEach(() => vi.unstubAllGlobals());

describe("PackageMark", () => {
  it("draws icon_url as a mask in currentColor, never as an image", async () => {
    const probes = stubImages();
    const { container } = render(<PackageMark iconUrl={URL} />);
    const mark = container.querySelector<HTMLElement>("[data-package-icon]")!;
    expect(mark.dataset.packageIcon).toBe(URL);
    // A mask has no size of its own: without one it is invisible.
    expect(mark).toHaveClass("bg-current", "size-4");
    // A file still on its way would paint nothing, so a disc stands in.
    expect(mark.style.maskImage).toContain("data:image/svg+xml");
    await act(async () => probes[0]!.onload());
    expect(mark.style.maskImage).toContain(URL);
    expect(container.querySelector("img")).toBeNull();
  });

  it("gives a token's mark a size of its own, as a menu row sets none", () => {
    const { container } = render(<TokenIcon symbol="USDC" />);
    expect(container.firstElementChild).toHaveClass("size-4");
    const { container: chip } = render(
      <TokenIcon symbol="USDC" className="size-3" />,
    );
    expect(chip.firstElementChild).toHaveClass("size-3");
    expect(chip.firstElementChild).not.toHaveClass("size-4");
  });

  it("draws a preloaded mark at once and downloads it only once", async () => {
    const probes = stubImages();
    const url = "/api/packages/aomi%2Fpreloaded/icon";
    const { result } = renderHook(() => usePreloadMarks());
    result.current([url, url, null]);
    expect(probes).toHaveLength(1);
    await act(async () => probes[0]!.onload());
    const { container } = render(<PackageMark iconUrl={url} />);
    const mark = container.querySelector<HTMLElement>("[data-package-icon]")!;
    expect(mark.style.maskImage).toContain(url);
    expect(mark.dataset.markLoading).toBeUndefined();
    expect(probes).toHaveLength(1);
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
    it("retries a transient error on remount and ignores stale errors", async () => {
      const probes = stubImages();
      const url = "/flaky.svg";
      const first = render(<PackageMark iconUrl={url} />);
      await act(async () => probes[0]!.onerror());
      expect(first.container.querySelector("[data-package-icon]")).toBeNull();
      first.unmount();
      const retry = render(<PackageMark iconUrl={url} />);
      expect(probes).toHaveLength(2);
      retry.rerender(<PackageMark iconUrl="/new.svg" />);
      await act(async () => probes[1]!.onerror());
      expect(
        retry.container.querySelector<HTMLElement>("[data-package-icon]")!
          .dataset.packageIcon,
      ).toBe("/new.svg");
    });

    it("loads a host icon path from the configured Aomi origin, in CORS mode", () => {
      const probes = stubImages();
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
      // An absolute icon_url is used as given.
      expect(tile!.dataset.packageIcon).toBe("https://cdn.example/icon.svg");
      // The probe loads as the mask does, so a host without CORS falls back.
      expect(probes).toContainEqual(
        expect.objectContaining({
          src: `https://api.aomi.test${URL}`,
          crossOrigin: "anonymous",
        }),
      );
    });
  });
});
