import { describe, expect, it, vi } from "vitest";

import { Aomi } from "./aomi";
import { isAomiError } from "../api-error";
import type { CommitView } from "../commits";
import type { EvmSimulatedBuild, SvmSimulatedBuild } from "../pipeline/types";

const signer = "0x1111111111111111111111111111111111111111";
const operation = (name: string, query: string) => ({
  kind: "operation",
  name,
  description: name,
  method: "POST",
  href: `/v1/pipeline/operations/${name}${query}`,
  inputSchema: {
    type: "object",
    required: ["topic", "amount"],
    properties: { topic: { type: "string" }, amount: { type: "string" } },
  },
});
const simulation = {
  status: "passed",
  balanceChanges: [{ asset: "ETH", delta: "-0.1" }],
  approvals: [],
  warnings: [],
  fees: [],
  guards: [],
  gas: null,
  logs: [],
};
const evmBuild = {
  version: 4,
  family: "evm",
  status: "simulated",
  actions: [
    {
      chain_id: 8453,
      from: signer,
      to: "0x2222222222222222222222222222222222222222",
      data: "0x",
      value: "0",
      label: "Swap",
      kind: "swap",
    },
  ],
  origin: { agent: "aomi/main", operations: [] },
  simulation,
  expiresAt: 2_000_000_000,
  digest: "sha256:build",
  attestation: "a",
} as unknown as EvmSimulatedBuild;
const view: CommitView = {
  version: 1,
  commit_id: "c-1",
  thread_id: "pipeline:evm:sha256:build",
  stage_id: "direct:a:0",
  chain_family: "evm",
  chain_ref: "8453",
  signer,
  broadcaster: "hosted",
  state: "needs_signature",
  action: null,
  transaction_id: null,
  failure_code: null,
  batch: null,
  review: null,
  wallet_attempt: null,
};
const svmView: CommitView = {
  ...view,
  commit_id: "c-svm",
  thread_id: "pipeline:svm:sha256:build",
  stage_id: "svm:1",
  chain_family: "svm",
  chain_ref: "solana:mainnet",
  signer: "So1anaWa11et1111111111111111111111111111111",
};
function backend(views: CommitView[] = [view]) {
  const calls: {
    method: string;
    path: string;
    search: string;
    body: unknown;
  }[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path: url.pathname, search: url.search, body });
    const name = url.pathname.match(/operations\/(.+)$/)?.[1];
    if (name && method === "GET")
      return Response.json(operation(name, url.search));
    if (name) return Response.json({ status: "DONE" });
    if (
      url.pathname === "/v1/pipeline/operations" ||
      url.pathname === "/v1/pipeline/packages"
    )
      return Response.json({
        kind: "directory",
        path: url.pathname,
        entries: [],
      });
    if (url.pathname === "/v1/pipeline/evm/build")
      return Response.json(evmBuild);
    if (url.pathname === "/v1/pipeline/svm/build")
      return Response.json({
        ...evmBuild,
        family: "svm",
        actions: [],
        origin: { agent: "acme/jupiter", operations: [] },
      } as unknown as SvmSimulatedBuild);
    if (url.pathname === "/v1/pipeline/svm/commit")
      return Response.json({
        family: "svm",
        status: "committed",
        digest: evmBuild.digest,
        result: {},
        thread_id: svmView.thread_id,
        commits: [svmView],
      });
    if (url.pathname === "/v1/pipeline/evm/commit")
      return Response.json({
        family: "evm",
        status: "committed",
        digest: evmBuild.digest,
        result: {},
        thread_id: view.thread_id,
        commits: [view],
      });
    if (url.pathname === `/v1/pipeline/evm/commits/${view.commit_id}`)
      return Response.json(views.shift() ?? view);
    if (url.pathname === `/v1/pipeline/svm/commits/${svmView.commit_id}`)
      return Response.json(svmView);
    return Response.json({ error: "unexpected" }, { status: 500 });
  });
  return {
    calls,
    aomi: new Aomi({ baseUrl: "https://chat.example", guest: false, fetch }),
  };
}

async function simulate(aomi: Aomi, name = "stage_lifi_swap") {
  const agent = aomi.raw.pipeline.agent();
  return aomi.raw.pipeline.evm.build(
    agent.buildInput(await agent.operation(name), { amount: "0.1" }),
  );
}

describe("portable signing on raw.pipeline", () => {
  it("builds as the main agent when none is named, fills topic, and commits to one Commit", async () => {
    const { aomi, calls } = backend([
      { ...view, version: 2, state: "submitted" },
      { ...view, version: 3, state: "confirmed" },
    ]);
    expect(aomi).not.toHaveProperty("pipeline");
    const build = await simulate(aomi);

    expect(build.family).toBe("evm");
    expect(build.simulation.balanceChanges).toEqual(simulation.balanceChanges);
    expect(build.digest).toBe("sha256:build");
    expect(
      calls.find((call) => call.path === "/v1/pipeline/evm/build"),
    ).toMatchObject({
      search: "",
      body: {
        operation: "/v1/pipeline/operations/stage_lifi_swap",
        arguments: { amount: "0.1", topic: "stage_lifi_swap" },
      },
    });

    const commit = aomi.commits.fromPipeline(
      build,
      await aomi.raw.pipeline.evm.commit(build),
    );
    expect(
      calls.find((call) => call.path === "/v1/pipeline/evm/commit")?.search,
    ).toBe("?agent=aomi%2Fmain");
    expect([commit.ref, commit.kind, commit.state]).toEqual([
      "c-1",
      "evm_tx",
      "needs_signature",
    ]);
    await expect(commit.settled()).resolves.toMatchObject({
      state: "confirmed",
    });
    commit.close();
  });

  it("reads a portable commit with least scope and rejects it on its own thread", async () => {
    const calls: { path: string; thread: string | null; body?: string }[] = [];
    const scopes: string[][] = [];
    const client = new Aomi({
      baseUrl: "https://chat.example",
      guest: false,
      oauth: async (request) => {
        scopes.push([...request.scopes]);
        return {
          accessToken: "test",
          expiresAt: Date.now() + 60_000,
          resource: request.resource,
          scopes: request.scopes,
        };
      },
      fetch: async (url, init) => {
        const path = new URL(String(url)).pathname;
        if (path.endsWith("/build")) return Response.json(evmBuild);
        if (path.endsWith("/commit"))
          return Response.json({
            family: "evm",
            status: "committed",
            digest: evmBuild.digest,
            thread_id: view.thread_id,
            commits: [view],
          });
        if (path.includes("/operations/"))
          return Response.json(operation("swap", ""));
        calls.push({
          path,
          thread: new Headers(init?.headers).get("x-thread-id"),
          body: init?.body as string | undefined,
        });
        return Response.json(
          init?.method === "POST"
            ? { ...view, state: "rejected", version: 2 }
            : view,
        );
      },
    });
    const build = await simulate(client, "swap");
    const commit = client.commits.fromPipeline(
      build,
      await client.raw.pipeline.evm.commit(build),
    );
    try {
      await commit.refresh();
      expect(scopes.at(-1)).toEqual(["aomi:read"]);
      await commit.reject();
      const path = `/v1/pipeline/evm/commits/${view.commit_id}`;
      expect(calls.map((c) => c.path)).toEqual([path, path + "/manual"]);
      expect(calls.every((c) => c.thread === view.thread_id)).toBe(true);
      expect(JSON.parse(calls[1].body!)).toEqual({ kind: "rejected" });
    } finally {
      commit.close();
    }
  });

  it("lists and invokes the main agent's operations and its packages", async () => {
    const { aomi, calls } = backend();
    await expect(aomi.raw.pipeline.agent().operations()).resolves.toMatchObject(
      {
        kind: "directory",
      },
    );
    await expect(aomi.raw.pipeline.agent().packages()).resolves.toMatchObject({
      kind: "directory",
    });
    await aomi.raw.pipeline.agent().invoke("lifi_get_status", { amount: "1" });
    expect(calls.at(-1)).toMatchObject({
      method: "POST",
      path: "/v1/pipeline/operations/lifi_get_status",
      search: "",
      body: { amount: "1", topic: "lifi_get_status" },
    });
  });

  it("runs as a named agent, and opens a Solana commit under its own family", async () => {
    const { aomi, calls } = backend();
    const agent = aomi.raw.pipeline.agent("acme/jupiter");
    const build = await aomi.raw.pipeline.svm.build(
      agent.buildInput(await agent.operation("svm_stage_tx"), { amount: "1" }),
      { transactionSafetyMode: "strict" },
    );
    expect(calls[0]).toMatchObject({
      path: "/v1/pipeline/operations/svm_stage_tx",
      search: "?agent=acme%2Fjupiter",
    });
    expect(build.family).toBe("svm");
    expect(
      calls.find((call) => call.path === "/v1/pipeline/svm/build"),
    ).toMatchObject({
      search: "?agent=acme%2Fjupiter",
      body: {
        operation: "/v1/pipeline/operations/svm_stage_tx",
        transactionSafetyMode: "strict",
      },
    });
    const commit = aomi.commits.fromPipeline(
      build,
      await aomi.raw.pipeline.svm.commit(build, {
        transactionSafetyMode: "yolo",
      }),
    );
    expect(commit.ref).toBe(svmView.commit_id);
    expect(calls.at(-1)).toMatchObject({
      path: "/v1/pipeline/svm/commit",
      search: "?agent=acme%2Fjupiter",
      body: { transactionSafetyMode: "yolo" },
    });
    await commit.refresh();
    expect(calls.at(-1)?.path).toBe(
      `/v1/pipeline/svm/commits/${svmView.commit_id}`,
    );
    commit.close();
  });
});

describe("Commit settlement", () => {
  const open = async (views: CommitView[]) => {
    const { aomi } = backend(views);
    const build = await simulate(aomi);
    return aomi.commits.fromPipeline(
      build,
      await aomi.raw.pipeline.evm.commit(build),
    );
  };

  it("rejects with the failure code and the view when it does not confirm", async () => {
    const commit = await open([
      { ...view, version: 2, state: "failed", failure_code: "reverted" },
    ]);
    const error = await commit.settled().catch((caught: unknown) => caught);
    expect(isAomiError(error, "reverted")).toBe(true);
    expect(error).toMatchObject({ view: { state: "failed" } });
    commit.close();
  });

  it("stops waiting when the signal aborts, before or during", async () => {
    const commit = await open([view, view, view]);
    const before = new AbortController();
    before.abort(new Error("before"));
    await expect(commit.settled({ signal: before.signal })).rejects.toThrow(
      "before",
    );
    const during = new AbortController();
    const waiting = commit.settled({ signal: during.signal });
    during.abort(new Error("during"));
    await expect(waiting).rejects.toThrow("during");
    commit.close();
  });

  it("signs the version it was handed, not one polled since", async () => {
    const changed = {
      ...view,
      version: 2,
      review: { digest: "d2" } as CommitView["review"],
    };
    const commit = await open([changed, changed]);
    // Polling (here, a waiter's) moves the view on; nobody reviewed it.
    const stop = new AbortController();
    const waiting = commit.settled({ signal: stop.signal });
    await vi.waitFor(() => expect(commit.view.version).toBe(2));
    stop.abort();
    await waiting.catch(() => undefined);
    const error = await commit.sign().catch((caught: unknown) => caught);
    expect(isAomiError(error, "commit_stale")).toBe(true);
    commit.close();
  });
});
