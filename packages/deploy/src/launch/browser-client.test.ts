// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { createLaunchClient } from "./browser-client";

/** Capture the URL + body of every request the client makes. */
function recordingClient() {
  const calls: { url: string; body?: unknown }[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  const client = createLaunchClient({
    fetch: fetchMock as unknown as typeof fetch,
  });
  return { client, calls };
}

describe("project client", () => {
  it("reads the account or one project", async () => {
    const { client, calls } = recordingClient();
    await client.deployments.projects();
    await client.deployments.projects({ projectId: 42 });
    expect(calls.map(({ url }) => url)).toEqual([
      "/api/build/deployments/projects",
      "/api/build/deployments/projects?projectId=42",
    ]);
  });
  it("does not expose removed native lifecycle methods", () => {
    const { client } = recordingClient();
    expect(client).not.toHaveProperty("deploy");
    expect(client.deployments).not.toHaveProperty("promote");
  });
});
