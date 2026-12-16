import { describe, expect, it } from "vitest";
import { assertBuildBatch } from "./commit-batch";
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

describe("Build commit batch", () => {
  it("accepts a single commit without batch metadata", () => {
    expect(assertBuildBatch(preparation)).toBe(view);
  });

  it.each([
    { ...preparation, commits: [] },
    { ...preparation, family: "svm" as const },
    { ...preparation, commits: [view, { ...view, commit_id: "B" }] },
    { ...preparation, commits: [{ ...view, commit_id: "" }] },
    { ...preparation, thread_id: "" },
    {
      ...preparation,
      commits: [
        member("A", 0, ["A", "B"]),
        { ...member("B", 1, ["A", "B"]), chain_family: "svm" as const },
      ],
    },
    {
      ...preparation,
      commits: [{ ...view, thread_id: "another-owner-scope" }],
    },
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
      expect(() => assertBuildBatch(candidate)).toThrow(
        expect.objectContaining({ code: "invalid_commit" }),
      );
    },
  );

  it("chooses the batch leader regardless of response order", () => {
    const leader = member("A", 0, ["A", "B"]);
    expect(
      assertBuildBatch({
        ...preparation,
        commits: [member("B", 1, ["A", "B"]), leader],
      }),
    ).toBe(leader);
  });
});
