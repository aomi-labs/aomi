import { Execution, type ExternalTracker, type Submission } from "./execution";
import type { components } from "../generated/agent-v1/types";
import {
  AomiError,
  Transport,
  type Payment,
  type RequestOptions,
  type WriteOptions,
} from "./transport";

export type Preview = components["schemas"]["BuildPreview"];
export type Handle = {
  id: string;
  digest: string;
  cap?: string;
  environment: Transport["environment"];
};
export type Transaction =
  | {
      id: number;
      chain_id: number;
      from: string;
      to: string;
      data: string;
      value: string;
      gas?: string;
    }
  | {
      ids: number[];
      payer: string;
      cluster: string;
      transaction: string;
      recent_blockhash: string;
      last_valid_block_height: number | null;
    };
type Receipt = { purchased_at: number; price: Preview["price"] };
type Bundle = {
  id: string;
  digest: string;
  txs: Transaction[];
  receipt: Receipt;
};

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
  #transport: Transport;
  #cap?: string;
  #preview: Preview;
  constructor(transport: Transport, preview: Preview, cap?: string) {
    path(preview.id);
    if (
      (cap === undefined
        ? !transport.authenticated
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
  get id() {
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
    return this.#preview.txs as readonly Record<string, unknown>[];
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
  get purchased() {
    return ["purchased", "committed"].includes(this.#preview.state);
  }
  get status() {
    return this.#preview.state === "expired" ? "expired" : "ready";
  }
  #checkoutBlock() {
    if (this.purchased) return;
    if (this.status === "expired") return "build_expired";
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
      : this.status === "expired"
        ? "build_expired"
        : undefined;
    return {
      retrieve: { available: !reason, reason },
      review: { available: !review, reason: review },
      commit: { available: !commit, reason: commit },
    };
  }
  get can() {
    const { retrieve, review, commit } = this.actions;
    return {
      retrieve: retrieve.available,
      review: review.available,
      commit: commit.available,
    };
  }
  toJSON() {
    const {
      id,
      digest,
      chain,
      network,
      sender,
      effects,
      fees,
      warnings,
      price,
      policy,
      status,
      purchased,
      expiresAt,
      transactions,
    } = this;
    return {
      id,
      digest,
      chain,
      network,
      sender,
      effects,
      fees,
      warnings,
      price,
      policy,
      status,
      purchased,
      expiresAt,
      transactions,
    };
  }
  /** Secret. The capability authorizes every Build from this run. */
  exportHandle(): Handle {
    return {
      id: this.id,
      digest: this.digest,
      cap: this.#cap,
      environment: this.#transport.environment,
    };
  }
  async refresh(options: RequestOptions = {}) {
    const fresh = await this.#transport.send<Preview>(
      path(this.id),
      options,
      undefined,
      this.#cap,
    );
    if (fresh.id !== this.id || fresh.digest !== this.digest)
      throw new AomiError("digest_mismatch", "Build changed during refresh");
    this.#preview = fresh;
    return this;
  }
  get execution() {
    if (!this.#preview.commit) return undefined;
    const submission = this.#preview.commit as unknown as Submission;
    if (submission.build !== this.id)
      throw new AomiError("invalid_commit", "Unexpected stored submission");
    return new Execution(this.#transport, submission);
  }
  track(hashes: readonly string[], tracker: ExternalTracker) {
    if (
      !this.purchased ||
      this.signer?.custody === "aomi" ||
      !hashes.length ||
      hashes.some((h) => !h.trim())
    )
      throw new AomiError(
        "invalid_submission",
        "Supply wallet hashes for a retrieved Build",
      );
    return new Execution(
      this.#transport,
      { build: this.id },
      { hashes, tracker },
    );
  }
  /** Sign and broadcast through the owning account under its wallet policy. */
  async commit(options: WriteOptions & { payment?: Payment } = {}) {
    const { reason } = this.actions.commit;
    const amount = this.price.amountAtomic;
    if (reason || amount === null)
      throw new AomiError(
        reason ?? "missing_price",
        this.policy.fix ?? "Build cannot be committed",
      );
    const result = await this.#transport.send<Submission>(
      path(this.id) + "/commit",
      options,
      { digest: this.digest },
      undefined,
      this.purchased || BigInt(amount) === BigInt(0)
        ? undefined
        : { price: amount, payment: options.payment },
    );
    if (result.build !== this.id)
      throw new AomiError("invalid_commit", "Unexpected commit response");
    this.#preview = {
      ...this.#preview,
      state: "committed",
      commit: result as unknown as Preview["commit"],
    };
    return new Execution(this.#transport, result);
  }
  async retrieve(options: WriteOptions & { payment?: Payment } = {}) {
    const { reason } = this.actions.retrieve;
    const amount = this.price.amountAtomic;
    if (reason || amount === null)
      throw new AomiError(
        reason ?? "missing_price",
        this.policy.fix ?? "Build cannot be retrieved",
      );
    const bundle = await this.#transport.send<Bundle>(
      path(this.id) + "/retrieve",
      options,
      { digest: this.digest },
      this.#cap,
      this.purchased || BigInt(amount) === BigInt(0)
        ? undefined
        : { price: amount, payment: options.payment },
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

export function builds(transport: Transport) {
  async function get(
    id: string,
    { cap, ...options }: RequestOptions & { cap?: string } = {},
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
    async restore(handle: Handle, options: RequestOptions = {}) {
      if (
        handle.environment !== transport.environment ||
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
