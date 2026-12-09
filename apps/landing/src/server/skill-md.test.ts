// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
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

  it("is HTTP first and gives no MCP or CLI specifics", async () => {
    vi.stubEnv("NEXT_PUBLIC_BACKEND_URL", "https://api.aomi.dev");
    expect(await served()).not.toMatch(/mcp[.-]|npm|npx|@aomi-labs\/cli/i);
  });
});
