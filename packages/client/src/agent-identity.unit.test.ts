import { expect, it } from "vitest";
import { resolveAgentIdentity } from "./agent-identity";
it("uses a hosted agent's own display name without borrowing another publisher's artwork", () => {
  const result = resolveAgentIdentity({
    agent_id: 7,
    agent: "alice/aave",
    display_name: "Alice's agent",
    metadata: {},
  });
  expect(result.displayName).toBe("Alice's agent");
  expect(result.id).toBe("alice/aave");
  expect(result.brandId).toBe("");
});

it("names an agent with no card by its slug's name", () => {
  expect(resolveAgentIdentity("aomi/world-markets")).toEqual({
    id: "aomi/world-markets",
    brandId: "world-markets",
    displayName: "World Markets",
  });
  expect(resolveAgentIdentity("alice/aave").displayName).toBe("Aave");
});
