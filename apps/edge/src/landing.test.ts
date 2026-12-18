import { describe, expect, it, vi } from "vitest";

import { localAdmission, type EdgeEnv } from "./env";
import { handleRequest } from "./handler";

function call(method: string, path: string, headers: HeadersInit = {}) {
  const fetchImpl = vi.fn(async (_request: Request) =>
    Response.json({ ok: true }),
  );
  const pages = vi.fn(async (_request: Request) => new Response("page"));
  const env: EdgeEnv = {
    [localAdmission]: () => ["https://backend.example"],
    LANDING_HOSTS: "aomi.dev",
    LANDING_PAGES: { fetch: pages },
  };
  const response = handleRequest(
    new Request(`https://aomi.dev${path}`, { method, headers }),
    env,
    fetchImpl,
  );
  return { fetchImpl, pages, response };
}

describe("Landing surface", () => {
  it.each([
    ["GET", "/api/threads"],
    ["POST", "/api/thread/chat"],
    ["DELETE", "/api/threads/thread-1"],
  ])("forwards %s %s to the backend anonymously", async (method, path) => {
    const { fetchImpl, pages, response } = call(method, path, {
      authorization: "Bearer caller",
      cookie: "session=1",
    });
    expect((await response).status).toBe(200);
    expect(pages).not.toHaveBeenCalled();
    const [forwarded] = fetchImpl.mock.calls[0]!;
    expect(forwarded.url).toBe(`https://backend.example${path}`);
    expect(forwarded.headers.has("authorization")).toBe(false);
    expect(forwarded.headers.has("cookie")).toBe(false);
  });

  it.each([
    ["GET", "/api/public/catalog/models", "/api/thread/models"],
    ["GET", "/api/public/catalog/packages", "/api/catalog/packages"],
  ])("serves %s %s from the public catalog", async (method, path, upstream) => {
    const { fetchImpl, pages, response } = call(method, path);
    expect((await response).status).toBe(200);
    expect(pages).not.toHaveBeenCalled();
    expect(fetchImpl.mock.calls[0]![0].url).toBe(
      `https://backend.example${upstream}`,
    );
  });

  it.each([
    ["GET", "/api/sessions"],
    ["PATCH", "/api/sessions/thread-1"],
    ["GET", "/api/account"],
    ["GET", "/api/thread/catalog"],
    ["GET", "/api/og"],
    ["GET", "/"],
    ["GET", "/skill.md"],
    ["GET", "/b/build-1"],
  ])("passes %s %s to the Landing page Worker", async (method, path) => {
    const { fetchImpl, pages, response } = call(method, path);
    expect(await (await response).text()).toBe("page");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(pages.mock.calls[0]![0].url).toBe(`https://aomi.dev${path}`);
  });
});
