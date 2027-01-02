import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { EdgeEnv } from "../env";
import { handleRequest } from "../handler";

const session = vi.hoisted(() => ({ setCookie: "" }));
vi.mock("../auth/routes", () => ({
  handleAuthRequest: async (request: Request) =>
    new URL(request.url).pathname.startsWith("/api/auth/")
      ? new Response("{}", { headers: { "set-cookie": session.setCookie } })
      : null,
}));

const ORIGIN = "https://portal.example";
const pages = vi.fn();
const env = {
  PORTAL_HOSTS: "portal.example",
  EDGE_TOPOLOGY: "default",
  PORTAL_PAGES: { fetch: pages },
} as unknown as EdgeEnv;

function open(path: string, cookie?: string, method = "GET", origin = ORIGIN) {
  return handleRequest(
    new Request(origin + path, {
      method,
      headers: { accept: "text/html,*/*", ...(cookie && { cookie }) },
    }),
    env,
  );
}
const SEEN = "__Host-aomi-seen=1";
const LIVE = "__Secure-better-auth.session_token=t.s";

beforeEach(() => {
  pages.mockImplementation(
    async () => new Response("page", { headers: { "content-type": "text/html; charset=utf-8" } }),
  );
});
afterEach(() => pages.mockReset());

it.each([
  ["a new browser", undefined],
  ["only an analytics choice", "__Host-aomi-analytics-consent=accepted"],
  ["an emptied session cookie", "__Secure-better-auth.session_token="],
])("opens onboarding for %s and marks nothing", async (_who, cookie) => {
  const response = await open("/start?utm_source=x", cookie);
  expect(response.status).toBe(200);
  expect(response.headers.getSetCookie()).toEqual([]);
});

it.each([
  ["a session, live or ended", LIVE],
  ["a session on plain http", "better-auth.session_token=t.s"],
  ["the mark after sign-out", `other=1; ${SEEN}`],
])("sends %s to the app with its campaign tags", async (_who, cookie) => {
  const response = await open("/start?utm_source=x&utm_campaign=y", cookie);
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("/?utm_source=x&utm_campaign=y");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(pages).not.toHaveBeenCalled();
});

it("sends a new browser from home to onboarding with its campaign tags", async () => {
  const clicks = ["gclid", "fbclid", "twclid", "ttclid", "msclkid", "gbraid", "wbraid"];
  for (const query of ["", "?utm_source=x&utm_campaign=y", ...clicks.map((id) => `?${id}=x`)]) {
    const response = await open(`/${query}`);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`/start${query}`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.getSetCookie()).toEqual([]);
  }
});

it.each([
  ["a session, live or ended", "/", LIVE],
  ["the mark after sign-out", "/?utm_source=x", SEEN],
  ["an agent link", "/?agent=aomi%2Fhoodit&utm_source=x", undefined],
  ["the link to the connection guide", "/?connect=open", undefined],
  ["a sign-in return", "/?privy_oauth_code=c", undefined],
  ["another page", "/chat/a", undefined],
])("does not redirect %s", async (_what, path, cookie) => {
  expect((await open(path, cookie)).status).toBe(200);
});

it("redirects only page loads of home", async () => {
  expect((await open("/", undefined, "HEAD")).status).toBe(200);
  expect((await handleRequest(new Request(`${ORIGIN}/`), env)).status).toBe(200);
});

it("opens onboarding for a known browser when it is forced", async () => {
  expect((await open("/start?show=1", `${LIVE}; ${SEEN}`)).status).toBe(200);
});

it("renews the mark on a known browser's pages", async () => {
  for (const cookie of [LIVE, SEEN])
    expect((await open("/chat/a", cookie)).headers.getSetCookie()).toEqual([
      `${SEEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=34560000; Secure`,
    ]);
  pages.mockResolvedValue(new Response("js", { headers: { "content-type": "text/javascript" } }));
  expect((await open("/assets/a.js", LIVE)).headers.getSetCookie()).toEqual([]);
});

it("marks a browser when a session starts, not when one ends", async () => {
  session.setCookie = `${LIVE}; Path=/; HttpOnly`;
  const started = await open("/api/auth/guest", undefined, "POST");
  expect(started.headers.getSetCookie()).toEqual([session.setCookie, expect.stringContaining(SEEN)]);
  session.setCookie = "__Secure-better-auth.session_token=; Max-Age=0";
  const ended = await open("/api/auth/sign-out", LIVE, "POST");
  expect(ended.headers.getSetCookie()).toEqual([session.setCookie]);
});

it("marks a browser that leaves onboarding", async () => {
  const response = await open("/start", undefined, "POST");
  expect(response.status).toBe(204);
  expect(response.headers.get("set-cookie")).toContain(SEEN);
});
