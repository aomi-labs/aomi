// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./skill-md";

afterEach(() => vi.unstubAllEnvs());

const served = async (url: string) => {
  const response = await GET(new Request(url));
  expect(response.status).toBe(200);
  return response.text();
};

describe("GET /skill.md", () => {
  it("names the staging API on the staging site, whatever BACKEND_URL says", async () => {
    vi.stubEnv("BACKEND_URL", "https://api.aomi.dev");
    const body = await served("https://staging.aomi.dev/skill.md");
    expect(body).toContain("https://api-staging.aomi.dev/v1/run");
    expect(body).not.toMatch(/https:\/\/(?:api\.)?aomi\.dev\b/);
  });

  it("names the production API on the production site", async () => {
    vi.stubEnv("BACKEND_URL", undefined);
    expect(await served("https://aomi.dev/skill")).toContain(
      "https://api.aomi.dev/v1/run",
    );
  });

  it("uses BACKEND_URL on any other host", async () => {
    vi.stubEnv("BACKEND_URL", "http://127.0.0.1:8080/");
    const body = await served("http://localhost:3000/skill.md");
    expect(body).toContain("http://127.0.0.1:8080/v1/run");
    expect(body).not.toContain("aomi.dev");
  });

  it("refuses to guess an API it was not given", async () => {
    vi.stubEnv("BACKEND_URL", undefined);
    const response = await GET(new Request("http://localhost:3000/skill.md"));
    expect(response.status).toBe(503);
  });

  it("is HTTP first and gives no MCP or CLI specifics", async () => {
    vi.stubEnv("BACKEND_URL", "https://api.aomi.dev");
    const body = await served("https://aomi.dev/skill.md");
    expect(body).not.toMatch(/mcp[.-]|npm|npx|@aomi-labs\/cli/i);
  });
});
