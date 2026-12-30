import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { agentIcon, getAgentIcon } from "./agent-map";

const MARKED = ["main", "default", "auto", "orchestrator", "svm", "world-markets"];

describe("getAgentIcon", () => {
  it("marks Aomi's own modes and built-in agents in currentColor", () => {
    for (const id of MARKED) {
      const Icon = getAgentIcon(id);
      expect(Icon, id).toBeTypeOf("function");
      const markup = renderToStaticMarkup(createElement(Icon!));
      expect(markup, id).not.toMatch(/#[0-9a-f]{3,8}\b/iu);
      expect(markup, id).not.toMatch(/\b(?:href|src)="https?:\/\//u);
    }
  });

  it("holds no package logo and no prototype key", () => {
    for (const id of ["defillama", "hyperliquid", "zora", "binance", "lifi"]) {
      expect(getAgentIcon(id), id).toBeUndefined();
    }
    expect(getAgentIcon("constructor")).toBeUndefined();
    expect(getAgentIcon("toString")).toBeUndefined();
    expect(getAgentIcon("")).toBeUndefined();
  });
});

describe("agentIcon", () => {
  it("draws an agent without a logo from its id, and always as the same component", () => {
    const Icon = agentIcon("me/payday");
    expect(
      renderToStaticMarkup(createElement(Icon, { className: "size-3" })),
    ).toContain('data-identity="agent"');
    expect(agentIcon("me/payday")).toBe(Icon);
    expect(agentIcon("aomi/main", "main")).toBe(getAgentIcon("main"));
  });
});
