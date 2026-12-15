import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

const packageRoot = resolve(__dirname, "../..");
const read = (path: string) => readFileSync(resolve(packageRoot, path), "utf8");

describe("Tooltip", () => {
  it("fills every tooltip with the neutral tooltip role", () => {
    render(
      <Tooltip open>
        <TooltipTrigger>Library</TooltipTrigger>
        <TooltipContent>Open Library</TooltipContent>
      </Tooltip>,
    );
    const content = screen
      .getAllByText("Open Library")
      .map((node) => node.closest("[data-slot='tooltip-content']"))
      .find(Boolean);
    expect(content?.className).toContain("bg-aomi-tooltip");
    expect(content?.className).toContain("text-aomi-tooltip-ink");
  });

  it("maps the tooltip role to the grey tip, not brand blue, in both themes", () => {
    expect(read("src/themes/default.css")).toMatch(
      /--aomi-tooltip:\s*var\(--aomi-tip\);/,
    );
    const tokens = read("design-tokens.css");
    const tips = [...tokens.matchAll(/--aomi-tip:\s*(#[0-9a-f]{6});/g)].map(
      (m) => m[1],
    );
    expect(tips).toHaveLength(2); // light and dark
    for (const hex of tips) {
      const [r, g, b] = [1, 3, 5].map((i) =>
        parseInt(hex!.slice(i, i + 2), 16),
      );
      expect(r === g && g === b).toBe(true);
    }
  });
});
