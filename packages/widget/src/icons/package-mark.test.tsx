import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PackageMark } from "./package-mark";
import { PackageIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";

const URL = "/api/packages/aomi%2Fdefillama/icon";

describe("PackageMark", () => {
  it("draws icon_url as a mask in currentColor, never as an image", () => {
    const { container } = render(<PackageMark iconUrl={URL} />);
    const mark = container.querySelector<HTMLElement>("[data-package-icon]")!;
    expect(mark.dataset.packageIcon).toBe(URL);
    expect(mark).toHaveClass("bg-current");
    expect(mark.getAttribute("style")).toContain(`url("${URL}")`);
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows the generic package icon without an icon_url", () => {
    const { container } = render(<PackageMark iconUrl={null} />);
    expect(hasIcon(container, PackageIcon)).toBe(true);
    expect(container.querySelector("[data-package-icon]")).toBeNull();
  });
});
