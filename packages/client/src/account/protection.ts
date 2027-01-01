/**
 * An agent wallet's on-chain protection: its owner's own wallet owns it on
 * chain, and the chain checks its limits and apps too.
 *
 *   - `GET  /v1/account/wallets/:id/protection`          -> `AomiProtection`
 *   - `POST /v1/account/wallets/:id/protection/prepare`  -> `AomiProtectionPlan`
 *   - `POST /v1/account/wallets/:id/protection/submit`   -> `AomiProtectionPlan`
 *   - `POST /v1/account/commits/:id/owner-sign`          -> `AomiToSignNow`
 *   - `POST /v1/account/commits/:id/owner-sign/submit`   -> a commit, or the next
 *
 * Every connection with the wallet reads it. Only the owner's own session
 * in the Portal prepares and submits.
 *
 * A client shows a chain as protected only for `state: "on"`, signs a payload
 * exactly as it came, and never counts a signature before the server does.
 * Every sentence is the server's: an unknown word of a closed list keeps its
 * `text`.
 */
import type { CommitView } from "../commits";
import type { components } from "../generated/agent-v1/types";
import { asRecord, numberOrNull, responseReader } from "../internal/record";
import type { AomiHttpMethod, AomiRequestOptions } from "../types";
import { walletRequest, type RequestResponse } from "./wallets";

/** Whose logo a line has. Empty: a plain icon. */
export type AomiProtectionMark = {
  app?: string;
  token?: string;
  address?: string;
};

/** The wallet that owns an agent wallet on chain. */
export type AomiProtectionOwner = { address: string; name: string | null };

export type AomiProtectionPartState =
  | "asked"
  | "signed"
  | "sent"
  | "active"
  | "ended"
  | "rejected";

export type AomiProtectionChain = {
  /** CAIP-2. */
  chain: string;
  /**
   * `off`: Aomi's key owns it. `waiting`: a signature is missing, or not read
   * back yet. `on`: read from the chain. `changing`: trades stop here for a
   * moment. `unread`: the chain can't be read now.
   */
  state: "off" | "waiting" | "on" | "changing" | "unread";
  text: string;
  /** Protection can be turned on here. */
  offered: boolean;
  why_not: string | null;
  /** Unix seconds of the last read. */
  read_at: number | null;
  parts: {
    part: "spending" | "apps" | "roles";
    state: AomiProtectionPartState;
    text: string;
  }[];
};

/** One line of what the chain will check, or what stays Aomi's. */
export type AomiProtectionPlanLine = {
  /** The heading it stands under. */
  group: "everywhere" | "apps" | "addresses" | "inside_app" | "all_chains";
  text: string;
  mark: AomiProtectionMark;
  chains: string[];
  on_chain: boolean;
};

/** One line of what a signature says. */
export type AomiProtectionStepLine = {
  /** `USDC`. */
  title: string;
  /** `At most, a week · Base`. */
  text: string;
  /** `500`. */
  value: string | null;
  /** `200`, when it changes. */
  was: string | null;
  mark: AomiProtectionMark;
};

/** One signature. */
export type AomiProtectionStep = {
  id: string;
  chain: string;
  part: "spending" | "apps" | "roles" | "owner" | "end";
  title: string;
  text: string;
  /** Everything it allows. */
  lines: AomiProtectionStepLine[];
  state: "todo" | AomiProtectionPartState;
  /** The address that signs it. */
  signer: string;
  error: { code: string; text: string } | null;
};

/** What a wallet signs, exactly as it came. */
export type AomiSignPayload =
  /** `eth_signTypedData_v4`, with the wallet on `chain` first. */
  | { kind: "evm_typed_data"; typed_data: Record<string, unknown> }
  /** Sign it; the server sends it. */
  | { kind: "solana_transaction"; transaction_base64: string };

/** The one thing to sign now. */
export type AomiToSignNow = {
  step: string;
  signer: string;
  chain: string;
  /** Unix seconds. After it, prepare it again. */
  valid_until: number;
  payload: AomiSignPayload;
};

/** What the wallet answered. */
export type AomiSignResult =
  | { kind: "signature"; signature: string }
  | { kind: "transaction"; transaction_base64: string }
  /** The person said no in the wallet. */
  | { kind: "rejected" };

/** Everything one change needs signed, one after another. */
export type AomiProtectionPlan = {
  /** Null for a preview. */
  id: string | null;
  kind: "on" | "off" | "owner" | "rules";
  revision: number;
  lines: AomiProtectionPlanLine[];
  /** What has to be said before signing. */
  notes: string[];
  steps: AomiProtectionStep[];
  /** Null: nothing to sign now. */
  next: AomiToSignNow | null;
  /** Every step is active on chain. */
  done: boolean;
  /** What is true now: `Nothing changed`. */
  text: string;
};

export type AomiProtection = {
  wallet: {
    id: string;
    name: string;
    standing: "active" | "paused" | "archived";
  };
  /** Of the rules. */
  revision: number;
  text: string;
  /** Null: Aomi's key. */
  owners: {
    evm: AomiProtectionOwner | null;
    solana: AomiProtectionOwner | null;
  };
  /** Every chain this wallet works on, in the order to show. */
  chains: AomiProtectionChain[];
  /** Signatures that still wait. */
  open: AomiProtectionPlan | null;
  recovery: AomiProtectionRecovery;
};

/**
 * What the page outside Aomi needs to find the wallet again. The owner keeps it
 * as a file, exactly as it came; nothing in it is secret.
 */
export type AomiProtectionRecovery = {
  wallets: (
    | {
        /** Once for each app wallet it ever had. */
        address: string;
        app_wallet?: string;
      }
    /** The account of its roles on Solana, which isn't the wallet's address. */
    | { swig: string }
  )[];
  /** What it holds or has a limit for, without a chain's own coin. */
  tokens: {
    /** The number of an EVM chain, or `solana`. */
    chain: number | string;
    address: string;
  }[];
};

export type AomiProtectionOwners = { evm?: string; solana?: string };

export type AomiProtectionPrepare = {
  /** The rules revision it is made for. */
  revision: number;
  /** Makes nothing: a plan without an `id` or anything to sign. */
  preview?: true;
  action:
    | { kind: "on"; chains: string[]; owners: AomiProtectionOwners }
    | { kind: "off"; chains: string[] }
    /** Every protected chain of that family. */
    | { kind: "owner"; owners: AomiProtectionOwners }
    /** Bring every chain to the saved rules. */
    | { kind: "rules" }
    /** Read the chains again and ask only for what is missing. */
    | { kind: "continue" };
};

export type AomiProtectionSubmit = {
  plan: string;
  step: string;
  result: AomiSignResult;
};

/** Why the owner signs this trade; a tap is not enough. */
export type AomiOwnerSign = components["schemas"]["CommitOwnerSign"];

/** The commit after the signature, or the next thing to sign (a flash loan has two). */
export type AomiOwnerSignAnswer =
  | { commit: CommitView; next?: undefined }
  | { next: AomiToSignNow; commit?: undefined };

export const PROTECTION_ERROR_CODES = {
  /** The rules moved: read them again. */
  rulesChanged: "rules_changed",
  notOffered: "protection_not_offered",
  /** A contract wallet, Aomi's own key or the agent wallet itself. */
  owner: "protection_owner_invalid",
  notReady: "protection_not_ready",
  tooLarge: "protection_too_large",
  unread: "protection_chain_unread",
  planNotFound: "protection_plan_not_found",
  planReplaced: "protection_plan_replaced",
  stepSigned: "protection_step_signed",
  signature: "protection_signature_invalid",
  expired: "protection_expired",
  walletArchived: "wallet_archived",
} as const;

const { invalid, text } = responseReader("protection");

/** A missing list would read as "nothing is protected", so it fails instead. */
function list(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw invalid(`${field} must be an array`);
  return value;
}

function record(value: unknown, field: string): Record<string, unknown> {
  const found = asRecord(value);
  if (!found) throw invalid(`${field} must be an object`);
  return found;
}
function count(value: unknown, field: string): number {
  if (typeof value !== "number") throw invalid(`${field} must be a number`);
  return value;
}
const orNull = (value: unknown) => (typeof value === "string" ? value : null);
/** A word of a closed list. One from a newer server stays as it came. */
const word = <T extends string>(value: unknown, field: string) =>
  text(value, field) as T;

function parseMark(value: unknown): AomiProtectionMark {
  const { app, token, address } = asRecord(value) ?? {};
  return {
    ...(typeof app === "string" ? { app } : {}),
    ...(typeof token === "string" ? { token } : {}),
    ...(typeof address === "string" ? { address } : {}),
  };
}

export function parseToSignNow(value: unknown): AomiToSignNow {
  const next = record(value, "next");
  const payload = record(next.payload, "next.payload");
  return {
    step: text(next.step, "next.step"),
    signer: text(next.signer, "next.signer"),
    chain: text(next.chain, "next.chain"),
    valid_until: count(next.valid_until, "next.valid_until"),
    payload: parsePayload(payload),
  };
}

/** Nothing here can sign a payload it does not know. */
function parsePayload(payload: Record<string, unknown>): AomiSignPayload {
  switch (payload.kind) {
    case "evm_typed_data":
      return {
        kind: payload.kind,
        typed_data: record(payload.typed_data, "typed_data"),
      };
    case "solana_transaction":
      return {
        kind: payload.kind,
        transaction_base64: text(
          payload.transaction_base64,
          "transaction_base64",
        ),
      };
    default:
      throw invalid(`unsupported payload: ${String(payload.kind)}`);
  }
}

function parseStep(value: unknown): AomiProtectionStep {
  const step = record(value, "step");
  const error = asRecord(step.error);
  return {
    id: text(step.id, "step.id"),
    chain: text(step.chain, "step.chain"),
    part: word(step.part, "step.part"),
    title: text(step.title, "step.title"),
    text: text(step.text, "step.text"),
    lines: list(step.lines, "step.lines").map((entry) => {
      const line = record(entry, "step line");
      return {
        title: text(line.title, "line.title"),
        text: text(line.text, "line.text"),
        value: orNull(line.value),
        was: orNull(line.was),
        mark: parseMark(line.mark),
      };
    }),
    state: word(step.state, "step.state"),
    signer: text(step.signer, "step.signer"),
    error: error
      ? {
          code: text(error.code, "step.error.code"),
          text: text(error.text, "step.error.text"),
        }
      : null,
  };
}

export function parseProtectionPlan(value: unknown): AomiProtectionPlan {
  const plan = record(value, "plan");
  return {
    id: orNull(plan.id),
    kind: word(plan.kind, "plan.kind"),
    revision: count(plan.revision, "plan.revision"),
    lines: list(plan.lines, "plan.lines").map((entry) => {
      const line = record(entry, "plan line");
      return {
        group: word(line.group, "line.group"),
        text: text(line.text, "line.text"),
        mark: parseMark(line.mark),
        chains: list(line.chains, "line.chains").map((chain) =>
          text(chain, "line.chains"),
        ),
        on_chain: line.on_chain === true,
      };
    }),
    notes: list(plan.notes, "plan.notes").map((note) =>
      text(note, "plan.notes"),
    ),
    steps: list(plan.steps, "plan.steps").map(parseStep),
    next: plan.next ? parseToSignNow(plan.next) : null,
    done: plan.done === true,
    text: text(plan.text, "plan.text"),
  };
}

function parseOwner(value: unknown): AomiProtectionOwner | null {
  if (value === null || value === undefined) return null;
  const owner = record(value, "owner");
  return {
    address: text(owner.address, "owner.address"),
    name: orNull(owner.name),
  };
}

/** Checked, and kept as it came: a page of a later day may read more of it. */
function parseRecovery(value: unknown): AomiProtectionRecovery {
  const recovery = record(value, "recovery");
  for (const entry of list(recovery.wallets, "recovery.wallets")) {
    const wallet = record(entry, "recovery wallet");
    text(wallet.swig ?? wallet.address, "recovery.address");
  }
  for (const entry of list(recovery.tokens, "recovery.tokens")) {
    const { chain, address } = record(entry, "recovery token");
    if (typeof chain !== "number") text(chain, "recovery.chain");
    text(address, "recovery.address");
  }
  return recovery as unknown as AomiProtectionRecovery;
}

export function parseProtection(value: unknown): AomiProtection {
  const protection = record(value, "protection");
  const wallet = record(protection.wallet, "wallet");
  const owners = record(protection.owners, "owners");
  return {
    wallet: {
      id: text(wallet.id, "wallet.id"),
      name: text(wallet.name, "wallet.name"),
      standing: word(wallet.standing, "wallet.standing"),
    },
    revision: count(protection.revision, "revision"),
    text: text(protection.text, "text"),
    owners: {
      evm: parseOwner(owners.evm),
      solana: parseOwner(owners.solana),
    },
    chains: list(protection.chains, "chains").map((entry) => {
      const chain = record(entry, "chain");
      return {
        chain: text(chain.chain, "chain.chain"),
        state: word(chain.state, "chain.state"),
        text: text(chain.text, "chain.text"),
        offered: chain.offered === true,
        why_not: orNull(chain.why_not),
        read_at: numberOrNull(chain.read_at),
        parts: list(chain.parts, "chain.parts").map((entry) => {
          const part = record(entry, "part");
          return {
            part: word(part.part, "part.part"),
            state: word(part.state, "part.state"),
            text: text(part.text, "part.text"),
          };
        }),
      };
    }),
    open: protection.open ? parseProtectionPlan(protection.open) : null,
    recovery: parseRecovery(protection.recovery),
  };
}

const walletPath = (id: string) =>
  `/v1/account/wallets/${encodeURIComponent(id)}/protection`;
const commitPath = (id: string) =>
  `/v1/account/commits/${encodeURIComponent(id)}/owner-sign`;

type Signal = { signal?: AbortSignal };

/** An agent wallet's on-chain protection, and the trades its owner signs. */
export class AccountProtectionTransport {
  constructor(private readonly requestResponse: RequestResponse) {}

  async get(walletId: string, options: Signal = {}): Promise<AomiProtection> {
    return parseProtection(
      await this.request("GET", walletPath(walletId), options),
    );
  }

  /**
   * The signatures a change needs, with the first one to sign in `next`. It
   * takes the place of an open plan. With `preview` nothing is made.
   */
  async prepare(
    walletId: string,
    body: AomiProtectionPrepare,
    options: Signal = {},
  ): Promise<AomiProtectionPlan> {
    return parseProtectionPlan(
      await this.request("POST", `${walletPath(walletId)}/prepare`, {
        ...options,
        body,
      }),
    );
  }

  /** What the wallet answered. The same signature twice answers the same. */
  async submit(
    walletId: string,
    body: AomiProtectionSubmit,
  ): Promise<AomiProtectionPlan> {
    return parseProtectionPlan(
      await this.request("POST", `${walletPath(walletId)}/submit`, { body }),
    );
  }

  /**
   * What the owner signs for a commit with `owner_sign`, freshly built. Fails
   * with `commit_version_conflict` when the commit moved since it was read.
   */
  async prepareCommit(
    commitId: string,
    version: number,
    /** The Solana wallet that signs takes v1 transactions. Only it knows. */
    options: { canSignV1Transaction?: boolean } = {},
  ): Promise<AomiToSignNow> {
    const body = {
      version,
      ...(options.canSignV1Transaction && { can_sign_v1_transaction: true }),
    };
    return parseToSignNow(
      await this.request("POST", commitPath(commitId), { body }),
    );
  }

  /** The owner's answer for a commit. */
  async submitCommit(
    commitId: string,
    version: number,
    result: AomiSignResult,
  ): Promise<AomiOwnerSignAnswer> {
    const answer = record(
      await this.request("POST", `${commitPath(commitId)}/submit`, {
        body: { version, result },
      }),
      "commit",
    );
    if (answer.payload) return { next: parseToSignNow(answer) };
    text(answer.commit_id, "commit_id");
    return { commit: answer as unknown as CommitView };
  }

  private request(
    method: AomiHttpMethod,
    path: string,
    options?: AomiRequestOptions,
  ): Promise<unknown> {
    return walletRequest(this.requestResponse, method, path, options);
  }
}
