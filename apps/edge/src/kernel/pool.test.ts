// @vitest-environment node
import { expect, it, vi } from "vitest";
import worker, { handleRequest } from "../index";
import dev from "../dev";
import { localAdmission } from "../env";
import { admission, originFetch } from "./pool";

it("re-reads admission on reconnect and fails closed on empty, invalid or unavailable state", async () => {
  const path = "/api/_internal/agent/sessions/same/stream?stream_epoch=e1&event_sequence=7";
  const request = () => new Request("https://api.aomi.dev" + path, { headers: { "X-Thread-Id": "same" } });
  const frame = '{"type":"resync"}\n';
  const targets: string[] = [];
  vi.stubGlobal("fetch", async (req: Request) => {
    targets.push(req.url);
    expect(req.headers.get("CF-Access-Client-Secret")).toBe("fixture");
    expect(req.redirect).toBe("manual");
    return new Response(frame, { headers: { "content-type": "application/x-ndjson" } });
  });
  try {
    for (const host of ["a", "b", "invalid", "empty", "down"]) {
      const FLEET = { fetch: async () => {
        if (host === "down") throw Error("offline");
        const origins = host === "empty" ? [] : [host === "invalid" ? "https://evil.example" : `https://${host}.origins.aomi.dev`];
        return Response.json({ generation: 1, origins });
      } };
      const response = await worker.fetch(request(), { FLEET, FLEET_ACCESS_ID: "edge", FLEET_ACCESS_SECRET: "fixture" }, { waitUntil() {} });
      if (host === "a" || host === "b") expect(await response.text()).toBe(frame);
      else {
        expect(response.status).toBe(503);
        expect(response.headers.get("cache-control")).toBe("no-store");
      }
    }
    expect(targets).toEqual(["https://a.origins.aomi.dev" + path, "https://b.origins.aomi.dev" + path]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("never asks for backend admission on unrelated routes", async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 503 }));
  const env = { FLEET: { fetch }, API_SERVER_ORIGIN: "https://agent.example" };
  for (const path of ["/.well-known/x402", "/unknown"]) {
    await worker.fetch(new Request("https://api.aomi.dev" + path), env, { waitUntil() {} });
  }
  await handleRequest(new Request("https://api.aomi.dev/api/state", { method: "OPTIONS" }), env);
  await handleRequest(new Request("https://api.aomi.dev/api/platforms"), {
    ...env, MANAGER_ORIGIN: "https://manager.example",
  }, async () => new Response("ok"));
  expect(fetch).not.toHaveBeenCalled();
});

it("rejects the entire admission response for a malformed or unscoped origin", async () => {
  const valid = "https://intent-1.origins.aomi.dev";
  for (const generation of [0, -1, 1.5, "1", null]) {
    const FLEET = { fetch: async () => Response.json({ generation, origins: [valid] }) };
    expect(await admission({ FLEET })).toEqual([]);
  }
  for (const origin of [
    "https://-bad.origins.aomi.dev",
    "https://nested.a.origins.aomi.dev",
    "http://127.0.0.1:8080",
    "https://host.tail.ts.net",
    valid + ":443",
    valid + "/",
    valid + ".example",
    valid + "@evil.example",
  ]) {
    const FLEET = { fetch: async () => Response.json({ generation: 1, origins: [valid, origin] }) };
    expect(await admission({ FLEET }), origin).toEqual([]);
  }
});

it("ignores string-keyed admission vars outside the local entry", async () => {
  const env = {
    admitted: ["https://evil.example"],
    LOCAL_BACKENDS: "http://127.0.0.1:8080",
    API_SERVER_ORIGIN: "https://agent.example",
  };
  const fetch = vi.fn(async () => new Response("unexpected"));
  for (const path of ["/health", "/api/public/catalog/models"]) {
    const response = await handleRequest(new Request("https://aomi.dev" + path), {
      ...env, LANDING_HOSTS: path === "/health" ? "" : "aomi.dev",
    }, fetch);
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  expect(fetch).not.toHaveBeenCalled();
});

it("accepts only configured loopback or HTTPS Tailscale origins in dev", async () => {
  const fetch = vi.fn(async (req: Request) => new Response(req.url));
  vi.stubGlobal("fetch", fetch);
  try {
    for (const origin of ["http://127.0.0.1:8080", "http://localhost:8080", "https://box.tail.ts.net:3453"]) {
      const result = await dev.fetch(new Request("http://localhost/health"), { LOCAL_BACKENDS: origin }, { waitUntil() {} });
      expect(await result.text()).toBe(origin + "/health");
    }
    for (const origin of ["http://box.tail.ts.net", "https://box.ts.net.example", "https://user@box.ts.net", "http://127.0.0.1:8080/path"]) {
      const result = await dev.fetch(new Request("http://localhost/health"), { LOCAL_BACKENDS: origin }, { waitUntil() {} });
      expect(result.status).toBe(503);
    }
    expect(fetch).toHaveBeenCalledTimes(3);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("fails over anonymous catalog reads without forwarding credentials", async () => {
  const origins = ["https://one.example", "https://two.example", "https://three.example"];
  const attempts: Request[] = [];
  const response = await handleRequest(
    new Request("https://aomi.dev/api/public/catalog/models?agent=private", {
      headers: { authorization: "Bearer private", cookie: "session=private" },
    }),
    { LANDING_HOSTS: "aomi.dev", [localAdmission]: () => origins },
    async (req) => {
      attempts.push(req);
      if (attempts.length === 1) throw Error("offline");
      if (attempts.length === 2) return new Response(null, { status: 503 });
      return Response.json(["model"]);
    },
  );
  expect(await response.json()).toEqual(["model"]);
  expect(attempts.map(req => req.url)).toEqual(origins.map(origin => origin + "/api/thread/models"));
  for (const req of attempts) {
    expect(req.headers.has("authorization")).toBe(false);
    expect(req.headers.has("cookie")).toBe(false);
    expect(req.redirect).toBe("manual");
  }
});

it("keeps origin credentials off unrelated hosts and blocks the control path", async () => {
  const send = vi.fn(async (r: Request) => new Response(r.headers.get("CF-Access-Client-Secret")));
  const env = { FLEET: { fetch: send } };
  const origin = "https://a.origins.aomi.dev";
  const request = new Request(origin);
  expect((await originFetch(env, send)(request)).status).toBe(503);
  const wrapped = originFetch({ ...env, FLEET_ACCESS_ID: "data", FLEET_ACCESS_SECRET: "fixture" }, send);
  for (const path of [
    "/_fleet", "/_fleet/", "/_fleet?probe", "//_fleet", "/%5ffleet", "/%255ffleet", "/_fl%65et",
    "/_fleet%2Fdrain", "/%2F_fleet", "/%5C_fleet", "/api%2F..%2F_fleet", "/%zz",
  ]) {
    expect((await wrapped(new Request(origin + path))).status, path).toBe(503);
  }
  expect(send).not.toHaveBeenCalled();
  expect(await (await wrapped(new Request(origin + ".example"))).text()).toBe("");
});
