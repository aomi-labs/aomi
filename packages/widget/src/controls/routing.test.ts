import { describe, expect, it } from "vitest";
import { normalizeAomiRouting, routedAgent } from "./routing";

describe("normalizeAomiRouting", () => {
  it("routes an unconfigured widget to aomi/main", () => {
    const routing = normalizeAomiRouting();
    expect(routing).toEqual({ agents: [], defaultAgent: null, error: null });
    expect(routedAgent(routing, "aomi/aave")).toBeNull();
  });

  it("counts the default agent as listed", () => {
    expect(
      normalizeAomiRouting({
        agents: ["aomi/uniswap", "aomi/uniswap"],
        defaultAgent: "aomi/aave",
      }),
    ).toEqual({
      agents: ["aomi/uniswap", "aomi/aave"],
      defaultAgent: "aomi/aave",
      error: null,
    });
  });

  it("rejects an agent that is not a publisher/name slug", () => {
    expect(normalizeAomiRouting({ agents: ["uniswap"] }).error).toContain(
      "publisher/name",
    );
    expect(normalizeAomiRouting({ defaultAgent: "aave" }).error).toContain(
      "publisher/name",
    );
  });
});

describe("routedAgent", () => {
  const routing = normalizeAomiRouting({
    agents: ["aomi/uniswap"],
    defaultAgent: "aomi/aave",
  });

  it("keeps a listed agent the thread picked", () => {
    expect(routedAgent(routing, "aomi/uniswap")).toBe("aomi/uniswap");
  });

  it("falls back to the default for an unlisted or missing agent", () => {
    expect(routedAgent(routing, "aomi/research")).toBe("aomi/aave");
    expect(routedAgent(routing, null)).toBe("aomi/aave");
  });

  it("talks to aomi/main without a default", () => {
    expect(
      routedAgent(normalizeAomiRouting({ agents: ["aomi/uniswap"] }), null),
    ).toBeNull();
  });
});
