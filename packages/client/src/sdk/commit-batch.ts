import { AomiError } from "../api-error";
import type { CommitView } from "../commits";

/** One handle must cover every commit, even if the views arrived out of order. */
export function assertBuildBatch(result: {
  thread_id: string;
  commits: readonly CommitView[];
  family?: CommitView["chain_family"];
}): CommitView {
  const { thread_id, commits } = result;
  const invalid = () =>
    new AomiError("invalid_commit", "Expected one complete Build batch");
  if (
    typeof thread_id !== "string" ||
    !thread_id.trim() ||
    !Array.isArray(commits) ||
    !commits.length
  )
    throw invalid();

  const first: CommitView | undefined = commits[0];
  if (
    !first ||
    (first.chain_family !== "evm" && first.chain_family !== "svm") ||
    (result.family !== undefined && result.family !== first.chain_family)
  )
    throw invalid();
  const order = first.batch?.ordered_commit_ids;
  if (commits.length > 1 || first.batch) {
    if (
      !first.batch?.batch_id ||
      !Array.isArray(order) ||
      order.length !== commits.length ||
      new Set(order).size !== order.length
    )
      throw invalid();
  }

  const seen = new Set<string>();
  for (const view of commits) {
    if (
      typeof view?.commit_id !== "string" ||
      !view.commit_id.trim() ||
      seen.has(view.commit_id) ||
      view.thread_id !== thread_id ||
      view.chain_family !== first.chain_family
    )
      throw invalid();
    seen.add(view.commit_id);
    const batch = view.batch;
    if (
      order &&
      (!batch ||
        batch.batch_id !== first.batch?.batch_id ||
        !Number.isInteger(batch.index) ||
        order[batch.index] !== view.commit_id ||
        !Array.isArray(batch.ordered_commit_ids) ||
        batch.ordered_commit_ids.length !== order.length ||
        order.some((id, i) => id !== batch.ordered_commit_ids[i]))
    )
      throw invalid();
  }
  return order ? commits.find((view) => view.commit_id === order[0])! : first;
}
