// @vitest-environment node
import { expect, it, vi } from "vitest";
import { handleRequest } from "../handler";

const a = "https://a.origins.aomi.dev";
const b = "https://b.origins.aomi.dev";

function fleet(origins: string[]) {
  return {
    FLEET_ACCESS_ID: "edge",
    FLEET_ACCESS_SECRET: "fixture",
    FLEET: { fetch: vi.fn(async () => Response.json({ generation: 1, origins })) },
  };
}

for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
  it.each(["disconnect", "503"])(`never replays a streamed ${method} after %s`, async (failure) => {
    const env = fleet([a, b]);
    const init: RequestInit & { duplex: "half" } = {
      method,
      duplex: "half",
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("payload"));
          controller.close();
        },
      }),
      headers: { "CF-Access-Client-Secret": "caller", authorization: "Bearer example" },
    };
    const send = vi.fn(async (request: Request) => {
      const body = await request.text();
      if (failure === "disconnect") throw Error("lost reply");
      return new Response(body, { status: 503 });
    });
    const response = await handleRequest(new Request("https://api.aomi.dev/api/chat", init), env, send);
    expect(response.status).toBe(failure === "disconnect" ? 502 : 503);
    expect(send).toHaveBeenCalledTimes(1);
    const [request] = send.mock.calls[0];
    expect(request.method).toBe(method);
    expect(request.headers.get("CF-Access-Client-Secret")).toBe("fixture");
    expect(request.headers.get("authorization")).toBe("Bearer example");
    if (failure === "503") expect(await response.text()).toBe("payload");
  });
}

it("never follows an origin redirect with Access credentials", async () => {
  const send = vi.fn(async (_request: Request, _init?: RequestInit) =>
    Response.redirect("https://other.example/", 302));
  const result = await handleRequest(new Request("https://api.aomi.dev/health"), fleet([a, b]), send);
  expect(result.status).toBe(302);
  expect(send).toHaveBeenCalledTimes(1);
  const [request, init] = send.mock.calls[0];
  expect(request.headers.get("CF-Access-Client-Secret")).toBe("fixture");
  expect(request.redirect).toBe("manual");
  expect(init?.redirect).toBe("manual");
});

it("resumes a broken internal NDJSON stream on fresh admission using the last page cursor", async () => {
  const origins = [a];
  const env = fleet(origins);
  const sent: Request[] = [];
  const page = (event_sequence: number) => JSON.stringify({
    type: "page",
    page: { session_id: "same", events: [], has_more: false, cursor: { stream_epoch: "e1", event_sequence } },
  }) + "\n";
  const headers = { "content-type": "application/x-ndjson" };
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const send = async (request: Request) => {
    sent.push(request);
    if (sent.length > 1) return new Response(page(8), { headers });
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        stream = controller;
        controller.enqueue(new TextEncoder().encode(page(7)));
      },
    }), { headers });
  };
  const path = "/api/_internal/agent/sessions/same/stream?stream_epoch=e1&event_sequence=";
  const first = await handleRequest(new Request("https://api.aomi.dev" + path + "6"), env, send);
  expect(first.headers.get("content-type")).toBe("application/x-ndjson");
  const reader = first.body!.getReader();
  expect(new TextDecoder().decode((await reader.read()).value)).toBe(page(7));
  stream.error(Error("disconnected"));
  await expect(reader.read()).rejects.toThrow("disconnected");
  expect(sent).toHaveLength(1);
  origins.splice(0, 1, b);
  const resumed = await handleRequest(new Request("https://api.aomi.dev" + path + "7"), env, send);
  expect(await resumed.text()).toBe(page(8));
  expect(sent.map((req) => req.url)).toEqual([a + path + "6", b + path + "7"]);
  expect(env.FLEET.fetch).toHaveBeenCalledTimes(2);
});

it("passes public SSE and its opaque query cursor through the API Server", async () => {
  const env = {
    ...fleet([a]),
    EDGE_TOPOLOGY: "rc" as const,
    API_SERVER_ORIGIN: "https://agent-rc.aomi.dev",
    RC_OIDC_ACCOUNT_ID: "fixture",
    RC_OIDC_SUBJECT: "fixture",
    RC_OIDC_WORKFLOWS: "fixture",
  };
  const path = "/v1/agent/chat/same/stream?cursor=event-v1.opaque";
  const frame = 'event: page\ndata: {"cursor":"event-v1.next","events":[],"has_more":false}\n\n';
  const send = vi.fn(async (_request: Request) => new Response(frame, { headers: { "content-type": "text/event-stream" } }));
  const result = await handleRequest(new Request("https://api-rc.aomi.dev" + path, {
    headers: { authorization: "Bearer example" },
  }), env, send);
  expect(result.headers.get("content-type")).toBe("text/event-stream");
  expect(result.headers.get("cache-control")).toContain("no-transform");
  expect(await result.text()).toBe(frame);
  expect(env.FLEET.fetch).not.toHaveBeenCalled();
  const [request] = send.mock.calls[0];
  expect(request.url).toBe(env.API_SERVER_ORIGIN + path);
  expect(request.headers.has("CF-Access-Client-Secret")).toBe(false);
});
