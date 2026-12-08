import { describe, expect, it, vi } from "vitest";
import { AomiClient } from "../client";
import { AomiPipeline } from "./pipeline";
import { Aomi } from "./aomi";
import type { CommitView } from "../commits";
import type { EvmCommitResult } from "../pipeline/types";

const view: CommitView = {
  version: 1,
  commit_id: "00000000-0000-0000-0000-000000000001",
  thread_id: "standalone-scope",
  stage_id: "direct:original:0",
  chain_family: "evm",
  chain_ref: "1",
  signer: "0x1111111111111111111111111111111111111111",
  broadcaster: "wallet",
  state: "needs_signature",
  action: null,
  transaction_id: null,
  failure_code: null,
  batch: null,
  review: null,
  wallet_attempt: null,
};
const preparation: EvmCommitResult = {
  family: "evm",
  status: "committed",
  digest: "digest",
  result: {},
  thread_id: view.thread_id,
  commits: [view],
};
const member = (id: string, index: number, order: string[]): CommitView => ({
  ...view,
  commit_id: id,
  batch: {
    batch_id: "batch-1",
    index,
    ordered_stage_ids: order,
    ordered_commit_ids: order,
    sources: [],
    predecessor_commit_id: null,
    review_digest: "batch-digest",
  },
});

describe("durable public Pipeline continuation", () => {
  it("keeps Pipeline continuation and transaction safety on the Aomi facade", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json(view),
    );
    const aomi = new Aomi({
      baseUrl: "https://api.example",
      guest: false,
      fetch,
    });
    const controller = aomi.pipeline.evm.commits(preparation);
    try {
      await controller.refresh(view.commit_id);
      expect(fetch.mock.calls[0]?.[0]).toBe(
        `https://api.example/v1/pipeline/evm/commits/${view.commit_id}`,
      );
      expect(aomi.transactionSafety).toBe(aomi.raw.transactionSafety);
    } finally {
      controller.close();
    }
  });

  it("requests read authorization for read-only lifecycle refreshes", async () => {
    const observed: string[][] = [];
    const client = new AomiClient({
      baseUrl: "https://api.example",
      guest: false,
      fetch: vi.fn(async () => Response.json(view)),
      oauth: async (request) => {
        observed.push([...request.scopes]);
        return {
          accessToken: "disposable-test-token",
          expiresAt: Date.now() + 60_000,
          resource: request.resource,
          scopes: request.scopes,
        };
      },
    });
    const controller = new AomiPipeline(client.pipeline, client).evm.commits(
      preparation,
    );
    try {
      await controller.refresh(view.commit_id);
      expect(observed).toEqual([["aomi:read"]]);
    } finally {
      controller.close();
    }
  });
  it("refreshes and rejects through public Commit routes with the actual scope", async () => {
    const fetch = vi
      .fn()
      .mockImplementation(async (_url, init) =>
        Response.json(
          init.method === "POST"
            ? { ...view, version: 2, state: "rejected" }
            : view,
        ),
      );
    const client = new AomiClient({
      baseUrl: "https://api.example",
      guest: false,
      fetch,
    });
    const pipeline = new AomiPipeline(client.pipeline, client);
    const controller = pipeline.evm.commits(preparation);
    try {
      expect(controller.all()).toEqual([view]);
      await controller.refresh(view.commit_id);
      await controller.reject(view.commit_id);
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([
        `https://api.example/v1/pipeline/evm/commits/${view.commit_id}`,
        `https://api.example/v1/pipeline/evm/commits/${view.commit_id}/manual`,
      ]);
      for (const [, init] of fetch.mock.calls)
        expect(new Headers(init.headers).get("x-thread-id")).toBe(
          view.thread_id,
        );
      expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({
        kind: "rejected",
      });
    } finally {
      controller.close();
    }
  });

  it.each([
    { ...preparation, commits: [] },
    {
      ...preparation,
      commits: [{ ...view, thread_id: "another-owner-scope" }],
    },
    { ...preparation, commits: [{ ...view, chain_family: "svm" as const }] },
    { ...preparation, commits: [view, view] },
    { ...preparation, commits: [member("A", 0, ["A", "missing-member"])] },
    {
      ...preparation,
      commits: [member("A", 0, ["A", "B"]), member("B", 0, ["B", "A"])],
    },
    {
      ...preparation,
      commits: [member("A", 0, ["A"]), member("B", 1, ["A", "B"])],
    },
    {
      ...preparation,
      commits: [
        member("A", 0, ["A", "A", "B"]),
        member("B", 2, ["A", "A", "B"]),
      ],
    },
    {
      ...preparation,
      commits: [member("A", 0, ["A", "B"]), { ...view, commit_id: "B" }],
    },
  ])(
    "fails closed before a wallet or request for an empty or foreign commit",
    (candidate) => {
      const fetch = vi.fn();
      const client = new AomiClient({
        baseUrl: "https://api.example",
        guest: false,
        fetch,
      });
      expect(() =>
        new AomiPipeline(client.pipeline, client).evm.commits(candidate),
      ).toThrow();
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("follows a complete batch whatever order its views arrive in", () => {
    const client = new AomiClient({
      baseUrl: "https://api.example",
      guest: false,
    });
    const controller = new AomiPipeline(client.pipeline, client).evm.commits({
      ...preparation,
      commits: [member("B", 1, ["A", "B"]), member("A", 0, ["A", "B"])],
    });
    try {
      expect(controller.all().map((view) => view.commit_id)).toEqual([
        "B",
        "A",
      ]);
    } finally {
      controller.close();
    }
  });

  it("keeps raw-only construction compatible but requires an authenticated continuation client", () => {
    const client = new AomiClient({
      baseUrl: "https://api.example",
      guest: false,
    });
    expect(() =>
      new AomiPipeline(client.pipeline).evm.commits(preparation),
    ).toThrow("unavailable");
  });
});
