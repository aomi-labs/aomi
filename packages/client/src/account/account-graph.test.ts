import { describe, expect, it, vi } from "vitest";
import { AomiClient } from "../client";
import { AccountGraphApiError } from "./graph";

describe("shared account graph transport", () => {
  it("uses the same authenticated transport and CSRF intent for profile mutation", async () => {
    const fetch = vi.fn().mockResolvedValue(
      Response.json({
        user: { id: "account" },
        linkedAccounts: [],
        wallets: [],
      }),
    );
    const client = new AomiClient({
      baseUrl: "https://aomi.chat",
      fetch,
      getAccountBearer: async () => "opaque-session",
    });
    await client.account.updateAccount({ displayName: "Aron" });
    const [url, options] = fetch.mock.calls[0];
    expect(String(url)).toBe("https://aomi.chat/v1/account");
    expect(new Headers(options.headers).get("Authorization")).toBe(
      "Bearer opaque-session",
    );
    expect(new Headers(options.headers).get("X-Aomi-CSRF")).toBe("1");
    expect(JSON.parse(options.body)).toEqual({ displayName: "Aron" });
  });
  it("preserves typed error status and body without consuming the body twice", async () => {
    const client = new AomiClient({
      baseUrl: "https://aomi.chat",
      getAccountBearer: async () => "opaque-session",
      fetch: vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { error: "cannot_unlink_last_login_factor" },
            { status: 409 },
          ),
        ),
    });
    await expect(
      client.account.unlinkIdentity("identity"),
    ).rejects.toMatchObject({
      name: "AccountGraphApiError",
      status: 409,
      body: { error: "cannot_unlink_last_login_factor" },
    } satisfies Partial<AccountGraphApiError>);
  });
});

it("reads account schedules and sends CSRF intent when deleting an encoded job id", async () => {
  const job = {
    id: "id/1",
    paused: false,
    retired: null,
    next_run_at: 100,
    last_run: null,
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ scheduled_threads: [job] }))
    .mockResolvedValueOnce(Response.json(job))
    .mockResolvedValueOnce(Response.json({ runs: [] }))
    .mockResolvedValueOnce(Response.json({ deleted: true }));
  const { account } = new AomiClient({
    baseUrl: "https://aomi.chat",
    fetch,
    getAccountBearer: async () => "session",
  });
  expect(await account.listScheduled()).toEqual({ scheduled_threads: [job] });
  expect(await account.getScheduled(job.id)).toEqual(job);
  expect(await account.listScheduledRuns(job.id)).toEqual({ runs: [] });
  expect(await account.deleteScheduled(job.id)).toEqual({ deleted: true });
  const path = "/api/account/scheduled-intents";
  expect(
    fetch.mock.calls.map(([url, init]) => [new URL(url).pathname, init.method]),
  ).toEqual([
    [path, "GET"],
    [path + "/id%2F1", "GET"],
    [path + "/id%2F1/runs", "GET"],
    [path + "/id%2F1", "DELETE"],
  ]);
  const headers = new Headers(fetch.mock.calls[3][1].headers);
  expect(headers.get("Authorization")).toBe("Bearer session");
  expect(headers.get("X-Aomi-CSRF")).toBe("1");
});

it("posts reviewed workflows, read conditions and pause changes through the account transport", async () => {
  const fetch = vi
    .fn()
    .mockImplementation(async () => Response.json({ id: "job" }));
  const { account } = new AomiClient({
    baseUrl: "https://aomi.chat",
    fetch,
    getAccountBearer: async () => "session",
  });
  const draft = {
    name: "Brief",
    description: "Daily summary",
    files: [{ path: "main.md", text: "Check my holdings" }],
    runs: [
      {
        name: "main",
        file: "main.md",
        about: "",
        inputs: [],
        packages: [],
        can_trade: false,
      },
    ],
  };
  const binding = { version: 2, run: "main", inputs: {} };
  const watch = {
    ...binding,
    automatic_signer: "0xabc",
    condition: {
      program: "return balance > 0",
      summary: "Balance is above zero",
      recurring: true,
    },
    request_id: "retry-safe",
  };
  await account.listWorkflows();
  await account.saveWorkflow(draft);
  await account.runWorkflow("wf/1", binding);
  await account.scheduleWorkflow("wf/1", watch);
  await account.pauseScheduled("job/1", true);
  const path = "/api/account/workflows";
  expect(
    fetch.mock.calls.map(([url, init]) => [
      new URL(url).pathname,
      init.method,
      init.body ? JSON.parse(init.body) : null,
    ]),
  ).toEqual([
    [path, "GET", null],
    [path, "POST", draft],
    [path + "/wf%2F1/run", "POST", binding],
    [path + "/wf%2F1/schedule", "POST", watch],
    ["/api/account/scheduled-intents/job%2F1/pause", "POST", { paused: true }],
  ]);
  for (const [, init] of fetch.mock.calls.slice(1)) {
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer session",
    );
    expect(new Headers(init.headers).get("X-Aomi-CSRF")).toBe("1");
    expect(new Headers(init.headers).get("Content-Type")).toContain(
      "application/json",
    );
  }
});

it("removes precisely the reviewed workflow version through authenticated account transport", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ removed: true }));
  const { account } = new AomiClient({
    baseUrl: "https://aomi.chat",
    fetch,
    getAccountBearer: async () => "session",
  });
  expect(await account.removeWorkflow("wf/1", 3)).toEqual({ removed: true });
  const [url, init] = fetch.mock.calls[0];
  expect(String(url)).toBe(
    "https://aomi.chat/api/account/workflows/wf%2F1?version=3",
  );
  expect(init.method).toBe("DELETE");
  expect(new Headers(init.headers).get("X-Aomi-CSRF")).toBe("1");
  expect(new Headers(init.headers).get("Authorization")).toBe("Bearer session");
});

it("scopes balance, progress and prepare requests to the signed-in account", async () => {
  const step = { index: 0, label: "Read price", status: "ok" };
  const fetch = vi
    .fn()
    .mockImplementation(async () => Response.json({}))
    .mockResolvedValueOnce(
      new Response(
        'event: other\r\ndata: {"index":1}\r\n\r\nevent: step\ndata: {}\n\nevent: step\ndata: ' +
          JSON.stringify(step) +
          "\n\n",
        { headers: { "content-type": "text/event-stream" } },
      ),
    );
  const { account } = new AomiClient({
    baseUrl: "https://aomi.chat",
    fetch,
    getAccountBearer: async () => "session",
  });
  const { signal } = new AbortController();
  const onStep = vi.fn();
  await account.streamWorkflowRun("run/1", signal, onStep);
  expect(onStep.mock.calls).toEqual([[step]]);
  await account.getWorkflowRun("run/1", signal);
  await account.workflowBalance("w_1", "eip155:8453/native", signal);
  await account.prepareWorkflowRun("run/1");
  const path = "/api/account/workflows";
  expect(
    fetch.mock.calls.map(([url, init]) => {
      const headers = new Headers(init.headers);
      expect(headers.get("Authorization")).toBe("Bearer session");
      if (init.method === "POST") expect(headers.get("X-Aomi-CSRF")).toBe("1");
      return [init.method, new URL(url).pathname + new URL(url).search];
    }),
  ).toEqual([
    ["GET", path + "/runs/run%2F1/activity"],
    ["GET", path + "/runs/run%2F1"],
    ["GET", path + "/balance?wallet=w_1&asset=eip155%3A8453%2Fnative"],
    ["POST", path + "/runs/run%2F1/prepare"],
  ]);
  expect(new Headers(fetch.mock.calls[0][1].headers).get("accept")).toBe(
    "text/event-stream",
  );
});
