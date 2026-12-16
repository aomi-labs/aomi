// @vitest-environment node
import { expect, it, vi } from "vitest";
import worker from "../index";

it("re-reads admission on reconnect and fails closed on empty, invalid or unavailable state", async () => {
  const request = () => new Request("https://api.aomi.dev/api/stream?event_sequence=7", {
    headers: { "X-Thread-Id": "same", "Last-Event-ID": "7" },
  });
  const targets: string[] = [];
  vi.stubGlobal("fetch", async (req: Request) => {
    targets.push(req.url);
    expect(req.headers.get("last-event-id")).toBe("7");
    return new Response("data: frame\n\n", { headers: { "content-type": "text/event-stream" } });
  });
  try {
    for (const host of ["a", "b", "invalid", "empty", "down"]) {
      const FLEET = { fetch: async () => {
        if (host === "down") throw Error("offline");
        const origins = host === "empty" ? [] : [host === "invalid" ? "https://evil.example" : `https://${host}.origins.aomi.dev`];
        return Response.json({ generation: 1, origins });
      } };
      const response = await worker.fetch(request(), { FLEET }, { waitUntil() {} });
      if (host === "a" || host === "b") expect(await response.text()).toBe("data: frame\n\n");
      else expect(response.status).toBe(503);
    }
    expect(targets).toEqual(["https://a.origins.aomi.dev/api/stream?event_sequence=7",
      "https://b.origins.aomi.dev/api/stream?event_sequence=7"]);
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
  expect(fetch).not.toHaveBeenCalled();
});
