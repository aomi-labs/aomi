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

it.each(["disconnect", "503"])("never replays a submitted POST after %s", async (failure) => {
  const env = fleet([a, b]);
  const sent: Request[] = [];
  const response = await handleRequest(
    new Request("https://api.aomi.dev/api/chat", {
      method: "POST",
      body: "payload",
      headers: { "CF-Access-Client-Secret": "caller", authorization: "Bearer example" },
    }),
    env,
    async (request) => {
      sent.push(request);
      if (failure === "disconnect") throw Error("lost reply");
      return new Response(null, { status: 503 });
    },
  );
  expect(response.status).toBe(failure === "disconnect" ? 502 : 503);
  expect(sent).toHaveLength(1);
  expect(sent[0].headers.get("CF-Access-Client-Secret")).toBe("fixture");
  expect(sent[0].headers.get("authorization")).toBe("Bearer example");
  expect(await sent[0].text()).toBe("payload");
});

it("leaves a broken SSE stream to the client and re-reads admission on cursor resume", async () => {
  const origins = [a];
  const env = fleet(origins);
  const sent: Request[] = [];
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const send = async (request: Request) => {
    sent.push(request);
    if (sent.length > 1) return new Response("id: 8\ndata: new\n\n");
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        stream = controller;
        controller.enqueue(new TextEncoder().encode("id: 7\ndata: old\n\n"));
      },
    }), { headers: { "content-type": "text/event-stream" } });
  };
  const path = "/api/stream?stream_epoch=e1&event_sequence=";
  const first = await handleRequest(new Request("https://api.aomi.dev" + path + "6"), env, send);
  const reader = first.body!.getReader();
  expect(new TextDecoder().decode((await reader.read()).value)).toContain("id: 7");
  stream.error(Error("disconnected"));
  await expect(reader.read()).rejects.toThrow("disconnected");
  expect(sent).toHaveLength(1);
  origins.splice(0, 1, b);
  const resumed = await handleRequest(new Request("https://api.aomi.dev" + path + "7", {
    headers: { "Last-Event-ID": "7" },
  }), env, send);
  expect(await resumed.text()).toContain("id: 8");
  expect(sent.map((req) => req.url)).toEqual([a + path + "6", b + path + "7"]);
  expect(sent[1].headers.get("last-event-id")).toBe("7");
  expect(env.FLEET.fetch).toHaveBeenCalledTimes(2);
});
