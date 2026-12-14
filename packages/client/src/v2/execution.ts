import type { components } from "../generated/agent-v1/types";
import { AomiError, Transport, type RequestOptions } from "./transport";
type Commit = components["schemas"]["CommitView"];
export type Submission = {
  build: string;
  session?: string;
  thread_id?: string;
  commits?: Commit[];
};
export type SourceState = "pending" | "confirmed" | "reverted" | "failed";
export type DeliveryState = "pending" | "delivered" | "failed";
export type ExternalTracker = {
  source: (hash: string, signal: AbortSignal) => Promise<SourceState>;
  delivery?: (
    hashes: readonly string[],
    signal: AbortSignal,
  ) => Promise<DeliveryState>;
};
export type ExecutionStatus =
  | "pending"
  | "approval_required"
  | "submitted"
  | "confirmed"
  | "reverted"
  | "failed"
  | "delivery_pending"
  | "delivered"
  | "delivery_failed";
type WaitOptions = RequestOptions & { intervalMs?: number };
function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}
/** A managed execution is recovered by Build id. An external one uses its wallet's hashes. */
export class Execution {
  #transport: Transport;
  #views: Commit[];
  #hashes: string[];
  #tracker?: ExternalTracker;
  #delivery?: ExternalTracker["delivery"];
  #status: ExecutionStatus = "pending";
  readonly build: string;
  readonly session?: string;
  constructor(
    transport: Transport,
    submission: Submission,
    external?: { hashes: readonly string[]; tracker: ExternalTracker },
  ) {
    this.#transport = transport;
    this.build = submission.build;
    this.session = submission.session ?? submission.thread_id;
    this.#views = submission.commits ?? [];
    this.#hashes = external ? [...external.hashes] : [];
    this.#tracker = external?.tracker;
    this.#delivery = external?.tracker.delivery;
    this.#status = external ? "submitted" : this.#managedStatus();
  }
  get id() {
    return this.build;
  }
  get status() {
    return this.#status;
  }
  get hashes() {
    return this.#tracker
      ? [...this.#hashes]
      : [
          ...new Set(
            this.#views.flatMap((v) =>
              v.transaction_id ? [v.transaction_id] : [],
            ),
          ),
        ];
  }
  get commits() {
    return this.#views.map(
      ({ commit_id, state, transaction_id, failure_code, approval }) => ({
        id: commit_id,
        state,
        hash: transaction_id,
        failureCode: failure_code,
        approval,
      }),
    );
  }
  withDelivery(check: NonNullable<ExternalTracker["delivery"]>) {
    this.#delivery = check;
    return this;
  }
  #managedStatus(): ExecutionStatus {
    if (!this.#views.length) return "pending";
    if (
      this.#views.some((c) => c.failure_code?.toLowerCase().includes("revert"))
    )
      return "reverted";
    if (
      this.#views.some((c) =>
        ["rejected", "expired", "failed"].includes(c.state),
      )
    )
      return "failed";
    if (this.#views.every((c) => c.state === "confirmed")) return "confirmed";
    if (
      this.#views.some((c) =>
        ["awaiting_approval", "needs_signature", "awaiting_broadcast"].includes(
          c.state,
        ),
      )
    )
      return "approval_required";
    return this.hashes.length ? "submitted" : "pending";
  }
  async refresh(options: RequestOptions = {}) {
    const signal = this.#transport.signal(options);
    signal.throwIfAborted();
    if (this.#tracker) {
      const source = this.#tracker.source;
      const states = await Promise.all(
        this.#hashes.map((h) => source(h, signal)),
      );
      this.#status = states.includes("reverted")
        ? "reverted"
        : states.includes("failed")
          ? "failed"
          : states.every((s) => s === "confirmed")
            ? "confirmed"
            : "submitted";
    } else {
      if (!this.#views.length)
        throw new AomiError(
          "missing_commits",
          "No commit references in this submission",
        );
      this.#views = await Promise.all(
        this.#views.map(async (leg) => {
          if (
            !["evm", "svm"].includes(leg.chain_family) ||
            !leg.thread_id ||
            !leg.commit_id
          )
            throw new AomiError(
              "invalid_commit",
              "Incomplete commit reference",
            );
          const fresh = await this.#transport.portalJson<Commit>(
            "GET",
            "/v1/pipeline/" +
              leg.chain_family +
              "/commits/" +
              encodeURIComponent(leg.commit_id),
            { sessionId: leg.thread_id, signal },
          );
          if (
            fresh.commit_id !== leg.commit_id ||
            fresh.thread_id !== leg.thread_id ||
            fresh.chain_family !== leg.chain_family
          )
            throw new AomiError("invalid_commit", "Mismatched commit response");
          return fresh.version >= leg.version ? fresh : leg;
        }),
      );
      this.#status = this.#managedStatus();
    }
    if (this.#delivery && this.#status === "confirmed") {
      const state = await this.#delivery(this.hashes, signal);
      this.#status =
        state === "delivered"
          ? "delivered"
          : state === "failed"
            ? "delivery_failed"
            : "delivery_pending";
    }
    return this;
  }
  async wait(options: WaitOptions = {}) {
    const signal = this.#transport.signal(options, 120000);
    for (;;) {
      await this.refresh({ signal });
      if (!["pending", "submitted", "delivery_pending"].includes(this.status))
        return this;
      await pause(Math.max(250, options.intervalMs ?? 2000), signal);
    }
  }
}
