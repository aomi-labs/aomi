import type { BuildId, BuildCapability } from "./ids";
import { AomiError } from "../api-error";
import type { components } from "../generated/agent-v1/types";
import { assertBuildBatch } from "./commit-batch";
import type { BuildHttp, Payment, RequestOptions } from "./build-http";

type Wire = components["schemas"];
type Preview = Wire["BuildPreview"];
export type BuildHandle = {
  id: BuildId;
  digest: string;
  cap?: BuildCapability;
  origin: string;
};
export type Purchase = {
  transactions: Wire["BuildPurchase"]["txs"];
  receipt: Wire["BuildPurchase"]["receipt"];
};
type Checkout = RequestOptions & { payment?: Payment };

export function singleBuild(builds: readonly Build[]): Build {
  if (builds.length !== 1)
    throw new AomiError(
      "not_single_build",
      "Expected one Build, received " + builds.length,
    );
  return builds[0];
}

function price(raw: Preview["price"]) {
  const amount = raw.amount_atomic;
  if (raw.asset !== "USDC" || (amount != null && !/^\d+$/.test(amount)))
    throw new AomiError("invalid_price", "Invalid USDC quote");
  const digits = amount?.padStart(7, "0");
  return {
    asset: raw.asset,
    amountAtomic: amount ?? null,
    amount: digits
      ? (digits.slice(0, -6) + "." + digits.slice(-6)).replace(/\.?0+$/, "")
      : null,
  };
}

function path(id: string) {
  if (!/^bld_[a-f0-9]{32}$/.test(id)) throw new TypeError("Invalid Build id");
  return "/v1/builds/" + id;
}

export class Build {
  #transport: BuildHttp;
  #cap?: BuildCapability;
  #preview: Preview;
  #refreshVersion = 0;
  constructor(transport: BuildHttp, preview: Preview, cap?: BuildCapability) {
    path(preview.id);
    if (
      (cap === undefined
        ? !transport.authenticated && !transport.accountSession
        : !/^cap_[^\s]+$/.test(cap)) ||
      !/^[a-f0-9]{64}$/.test(preview.digest)
    )
      throw new AomiError(
        "invalid_build",
        "Missing Build capability or digest",
      );
    this.#transport = transport;
    this.#cap = cap;
    this.#preview = preview;
  }
  get id(): BuildId {
    return this.#preview.id;
  }
  get digest() {
    return this.#preview.digest;
  }
  get network() {
    return this.#preview.network;
  }
  get chain() {
    return this.#preview.chain;
  }
  get sender() {
    return this.#preview.sender;
  }
  get signer() {
    return this.#preview.signer;
  }
  get effects() {
    return this.#preview.effects;
  }
  get fees() {
    return this.#preview.fees;
  }
  get warnings() {
    return this.#preview.warnings ?? [];
  }
  get transactions() {
    return this.#preview.txs;
  }
  get expiresAt() {
    return this.#preview.expires_at;
  }
  get price() {
    return price(this.#preview.price);
  }
  get policy() {
    return this.#preview.policy;
  }
  get reviewUrl() {
    return this.#preview.review_url;
  }
  get #paid() {
    return this.state === "purchased" || this.state === "committed";
  }
  get state() {
    return this.#preview.state;
  }
  #checkoutBlock() {
    if (!this.#cap && !this.#transport.authenticated) return "oauth_required";
    if (this.#paid) return;
    if (this.state === "expired") return "build_expired";
    if (this.policy.blocked_by?.includes("sender")) return "sender_required";
    if (this.price.amountAtomic === null) return "simulation_required";
    if (!this.policy.passes) return "policy_blocked";
  }
  get actions() {
    const signer = this.#preview.signer;
    const block = this.#checkoutBlock();
    const reason = signer?.custody === "aomi" ? "sender_managed" : block;
    const commit = this.#transport.project
      ? "project_forbidden"
      : this.#cap || !this.#transport.authenticated
        ? "account_required"
        : !signer
          ? "signer_unknown"
          : signer.custody !== "aomi"
            ? "sender_external"
            : !signer.yours
              ? "sender_managed"
              : block;
    const review = !this.reviewUrl
      ? "review_unavailable"
      : this.state === "expired"
        ? "build_expired"
        : undefined;
    return {
      retrieve: { available: !reason, reason },
      review: { available: !review, reason: review },
      commit: { available: !commit, reason: commit },
    };
  }
  toJSON() {
    const { id, digest, state, chain, sender, price, expiresAt } = this;
    return { id, digest, state, chain, sender, price, expiresAt };
  }
  /** Secret. The capability authorizes every Build from this run. */
  exportHandle(): BuildHandle {
    return {
      id: this.id,
      digest: this.digest,
      cap: this.#cap,
      origin: this.#transport.origin,
    };
  }
  async refresh(options: RequestOptions = {}) {
    const version = ++this.#refreshVersion;
    const fresh = await this.#transport.send<Preview>(
      path(this.id),
      options,
      undefined,
      this.#cap,
    );
    if (fresh.id !== this.id || fresh.digest !== this.digest)
      throw new AomiError("digest_mismatch", "Build changed during refresh");
    // A long poll may have captured the Build before checkout or a newer read.
    if (
      version !== this.#refreshVersion ||
      (this.#preview.commit && !fresh.commit)
    )
      return this;
    if (this.#paid && fresh.state !== "committed" && fresh.state !== this.state)
      return this;
    this.#preview = fresh;
    return this;
  }
  #checkout(action: "commit" | "retrieve", options: Checkout) {
    const { reason } = this.actions[action];
    const amount = this.price.amountAtomic;
    if (reason || amount === null)
      throw new AomiError(
        reason ?? "missing_price",
        this.policy.fix ?? "Build cannot be finished",
      );
    return { amount: this.#paid ? "0" : amount, payment: options.payment };
  }

  /** Reopen a committed Build via its original batch. Never sign on the caller's behalf. */
  async commit(options: Checkout = {}) {
    const timeout = AbortSignal.timeout(options.timeoutMs ?? 30000);
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeout])
      : timeout;
    const committed =
      this.#preview.commit ??
      (await this.#transport.send<Wire["BuildCommit"]>(
        path(this.id) + "/commit",
        { ...options, signal },
        { digest: this.digest },
        this.#cap,
        this.#checkout("commit", options),
      ));
    if (committed.build !== this.id || committed.digest !== this.digest)
      throw new AomiError("invalid_commit");
    const leader = assertBuildBatch(committed);
    this.#preview = { ...this.#preview, state: "committed", commit: committed };
    return this.#transport.commits.get(leader.commit_id, { signal });
  }

  async retrieve(options: Checkout = {}): Promise<Purchase> {
    const bundle = await this.#transport.send<Wire["BuildPurchase"]>(
      path(this.id) + "/retrieve",
      options,
      { digest: this.digest },
      this.#cap,
      this.#checkout("retrieve", options),
    );
    if (
      bundle.id !== this.id ||
      bundle.digest !== this.digest ||
      !Array.isArray(bundle.txs) ||
      !bundle.receipt
    )
      throw new AomiError("invalid_bundle", "Unexpected retrieval response");
    this.#preview = { ...this.#preview, state: "purchased" };
    return { transactions: bundle.txs, receipt: bundle.receipt };
  }
}

export function builds(transport: BuildHttp) {
  async function get(
    id: BuildId,
    { cap, ...options }: RequestOptions & { cap?: BuildCapability } = {},
  ) {
    if (
      cap === undefined ? !transport.authenticated : !/^cap_[^\s]+$/.test(cap)
    )
      throw new TypeError("Invalid run capability");
    const preview = await transport.send<Preview>(
      path(id),
      options,
      undefined,
      cap,
    );
    if (preview.id !== id)
      throw new AomiError("invalid_build", "Unexpected Build id");
    return new Build(transport, preview, cap);
  }
  return {
    get,
    async restore(handle: BuildHandle, options: RequestOptions = {}) {
      if (
        handle.origin !== transport.origin ||
        (!handle.cap && !transport.authenticated)
      )
        throw new AomiError(
          "wrong_environment",
          "Use the original environment",
        );
      const build = await get(handle.id, { ...options, cap: handle.cap });
      if (build.digest !== handle.digest)
        throw new AomiError("digest_mismatch", "Unexpected Build digest");
      return build;
    },
  };
}
