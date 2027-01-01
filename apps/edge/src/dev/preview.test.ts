// @vitest-environment node
import { expect, it, vi } from "vitest";
import dev from "../dev";

vi.mock("../index", () => ({
  default: {
    fetch: async (req: Request) =>
      Response.json({
        url: req.url,
        method: req.method,
        key: req.headers.get("idempotency-key"),
        body: await req.text(),
      }),
  },
}));

const origin = "https://demo--8078--preview.chatgpt.site";
const ctx = { waitUntil: vi.fn() };

it.each([
  [origin + "/api/aomi/sessions", origin + "/v1/agent/sessions"],
  [
    origin + "/api/aomi/chat/t/stream?cursor=a",
    origin + "/v1/agent/chat/t/stream?cursor=a",
  ],
  [origin + "/api/aomi/chatty", origin + "/api/aomi/chatty"],
  [origin + "/api/aomi/account", origin + "/api/aomi/account"],
  ["https://example.org/api/aomi/chat", "https://example.org/api/aomi/chat"],
])(
  "routes only private Portal chat resources through the existing Worker (%s)",
  async (url, target) => {
    const res = await dev.fetch(new Request(url), {}, ctx);
    await expect(res.json()).resolves.toMatchObject({
      url: target,
      method: "GET",
    });
  },
);

it("preserves the message and idempotency key", async () => {
  const res = await dev.fetch(
    new Request(origin + "/api/aomi/chat", {
      method: "POST",
      body: "{}",
      headers: { "idempotency-key": "keep" },
    }),
    {},
    ctx,
  );
  await expect(res.json()).resolves.toEqual({
    url: origin + "/v1/agent/chat",
    method: "POST",
    key: "keep",
    body: "{}",
  });
});
