// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as agents } from "./agents-md";
import { GET as llms } from "./llms-txt";
import { GET } from "./skill-md";

afterEach(() => vi.unstubAllEnvs());

const served = async () => {
  const response = await GET();
  expect(response.status).toBe(200);
  return response.text();
};

describe("GET /skill.md", () => {
  it("names the API this build was given", async () => {
    vi.stubEnv("NEXT_PUBLIC_BACKEND_URL", "https://api-staging.aomi.dev/");
    const body = await served();
    expect(body).toContain("https://api-staging.aomi.dev/v1/run");
    expect(body).not.toMatch(/https:\/\/(?:api\.)?aomi\.dev\b/);
  });

  it("refuses to guess an API it was not given", async () => {
    vi.stubEnv("NEXT_PUBLIC_BACKEND_URL", undefined);
    expect((await GET()).status).toBe(503);
  });

  it("is HTTP first, names the MCP server once and gives no CLI specifics", async () => {
    vi.stubEnv("NEXT_PUBLIC_BACKEND_URL", "https://api.aomi.dev");
    const body = await served();
    expect(body.match(/mcp[.-]/gi)).toHaveLength(1);
    expect(body.indexOf("/v1/run")).toBeLessThan(body.indexOf("mcp."));
    expect(body).not.toMatch(/npm|npx|@aomi-labs\/cli/i);
  });
});

describe("the MCP server in every agent file", () => {
  it.each([
    ["https://api.aomi.dev", "https://mcp.aomi.dev/"],
    ["https://api-staging.aomi.dev", "https://mcp-staging.aomi.dev/"],
    ["https://api-rc.aomi.dev", "https://mcp-rc.aomi.dev/"],
    ["http://127.0.0.1:8080", "https://mcp.aomi.dev/"],
  ])("beside %s is %s", async (api, mcp) => {
    vi.stubEnv("NEXT_PUBLIC_BACKEND_URL", api);
    for (const get of [GET, agents, llms]) {
      const body = await (await get()).text();
      const hosts = body.match(/https?:\/\/(?:api|mcp|127)[^/\s`,]*/g)!;
      expect(body).toContain(mcp);
      expect(new Set(hosts)).toEqual(new Set([api, mcp.slice(0, -1)]));
    }
  });
});
