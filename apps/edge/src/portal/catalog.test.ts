import { expect, it, vi } from "vitest";

import { servePublicCatalog } from "./catalog";

const env = { BACKEND_ORIGINS: "https://a.example,https://b.example" };
const read = (fetchImpl: (request: Request) => Promise<Response>) =>
  servePublicCatalog(
    new Request("https://aomi.dev/api/public/catalog/models", {
      headers: { authorization: "Bearer caller", cookie: "session=1" },
    }),
    "models",
    env,
    fetchImpl,
  );

it("reads the catalog from the next origin when the first answers 502", async () => {
  const fetchImpl = vi
    .fn<(request: Request) => Promise<Response>>()
    .mockResolvedValueOnce(new Response("down", { status: 502 }))
    .mockResolvedValueOnce(Response.json(["gpt"]));
  const response = await read(fetchImpl);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(["gpt"]);
  expect(fetchImpl.mock.calls.map(([sent]) => sent.url)).toEqual([
    "https://a.example/api/thread/models",
    "https://b.example/api/thread/models",
  ]);
});

it("sends no caller credentials to either origin", async () => {
  const fetchImpl = vi
    .fn<(request: Request) => Promise<Response>>()
    .mockRejectedValueOnce(new TypeError("unreachable"))
    .mockResolvedValueOnce(Response.json(["gpt"]));
  expect((await read(fetchImpl)).status).toBe(200);
  expect(
    fetchImpl.mock.calls.map(([sent]) => [...sent.headers.keys()]),
  ).toEqual([
    ["accept", "x-thread-id"],
    ["accept", "x-thread-id"],
  ]);
});
