// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./skill-md";

afterEach(() => vi.unstubAllEnvs());

describe("GET /skill.md", () => {
  it("uses the staging server config throughout the served guide", async () => {
    vi.stubEnv("BACKEND_URL", "https://api-staging.aomi.dev/");
    vi.stubEnv("NEXT_PUBLIC_BACKEND_URL", "https://api.aomi.dev");
    const response = await GET(
      new Request("https://staging.aomi.dev/skill.md"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/markdown");
    const body = await response.text();
    expect(body).toContain("API=https://api-staging.aomi.dev");
    expect(body).toContain("https://mcp-staging.aomi.dev/");
    expect(body).not.toMatch(/https:\/\/(?:api\.|mcp\.)?aomi\.dev\b/);
  });

  it.each([
    ["https://api.aomi.dev", "https://mcp.aomi.dev"],
    ["https://api-staging.aomi.dev", "https://mcp-staging.aomi.dev"],
    ["https://api-rc.aomi.dev", "https://mcp-rc.aomi.dev"],
  ])(
    "keeps the public hosts for %s behind a loopback adapter",
    async (api, mcp) => {
      vi.stubEnv("BACKEND_URL", api);
      const response = await GET(
        new Request("http://127.0.0.1:40039/skill.md"),
      );
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).toContain(`API=${api}`);
      expect(body).toContain(`${mcp}/`);
      expect(body).not.toMatch(/^source:/m);
      expect(body).not.toMatch(
        /https?:\/\/(?:127\.0\.0\.1|localhost)(?:[/:]|$)/,
      );
    },
  );

  it.each([undefined, "https://api.aomi.dev"])(
    "uses the staging origin with BACKEND_URL=%s",
    async (backend) => {
      vi.stubEnv("BACKEND_URL", backend);
      const response = await GET(new Request("https://staging.aomi.dev/skill"));
      expect(response.status).toBe(200);
      expect(await response.text()).toContain(
        "API=https://api-staging.aomi.dev",
      );
    },
  );

  it("uses production hosts on the production site", async () => {
    vi.stubEnv("BACKEND_URL", "https://api.aomi.dev");
    const response = await GET(new Request("https://aomi.dev/skill.md"));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("https://mcp.aomi.dev/");
  });

  it("omits the MCP pointer for an unrecognized backend", async () => {
    vi.stubEnv("BACKEND_URL", "http://127.0.0.1:8080");
    const response = await GET(new Request("http://localhost:3000/skill.md"));
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toContain("API=http://127.0.0.1:8080");
    expect(body).not.toContain("MCP is available");
    expect(body).not.toContain("mcp.aomi.dev");
  });
});
