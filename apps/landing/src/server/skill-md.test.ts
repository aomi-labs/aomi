// @vitest-environment node
import { describe, expect, it } from "vitest";
import { forDeployment } from "./skill-md";

const body =
  "MCP `https://mcp.aomi.dev/`, HTTP `https://api.aomi.dev`, review `https://aomi.dev/b/bld_1`";

describe("skill.md hosts", () => {
  it("names this deployment's API, MCP and site", () => {
    expect(
      forDeployment(
        body,
        "https://api-staging.aomi.dev",
        "https://staging.aomi.dev",
      ),
    ).toBe(
      "MCP `https://mcp-staging.aomi.dev/`, HTTP `https://api-staging.aomi.dev`, review `https://staging.aomi.dev/b/bld_1`",
    );
  });

  it("is unchanged in production or without a backend URL", () => {
    expect(
      forDeployment(body, "https://api.aomi.dev", "https://aomi.dev"),
    ).toBe(body);
    expect(forDeployment(body)).toBe(body);
  });
});
