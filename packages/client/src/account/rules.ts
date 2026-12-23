/**
 * An agent wallet's rules: what the agent may do without asking. A rule says
 * the agent may spend, take out, borrow or send up to an amount of a token,
 * per transaction, a day, a week or in total, at a place, on some chains.
 * What fits the rules goes; anything else asks the owner. A wallet starts
 * with one rule: any token, any app, no limit.
 *
 * Hand-written wire types until the generated client covers them:
 *   - `GET  /v1/account/agent-wallets/:id/rules`          -> `AomiWalletRules`
 *   - `POST /v1/account/agent-wallets/:id/rules`          -> `AomiRulesChangeResult`
 *   - `GET  /v1/account/agent-wallets/:id/rules/history`  -> `AomiRuleHistoryLine[]`
 *   - `GET  /v1/account/rules/catalog`                    -> `AomiRuleCatalog`
 *   - `GET  /v1/account/rule-changes/:id`                 -> `AomiRuleChange`
 *   - `POST /v1/account/rule-changes/:id/approve|decline` -> `AomiWalletRules`
 * Writes are for the owner's own session: the portal or a CLI login.
 */
import { AomiApiError } from "../api-error";
import { SUPPORTED_CHAINS } from "../chains";
import { asRecord, numberOrNull, responseReader } from "../internal/record";
import type {
  AomiHttpMethod,
  AomiRequestOptions,
  AomiWalletFamily,
} from "../types";
import { askModeOf, type AomiAskMode } from "./ask-modes";
import { walletRequest, type RequestResponse } from "./wallets";

export const RULE_ACTIONS = ["spend", "take_out", "borrow", "send"] as const;
export type AomiRuleAction = (typeof RULE_ACTIONS)[number];

export const RULE_PERS = ["transaction", "day", "week", "total"] as const;
/** Days reset at 00:00 UTC; weeks start on Monday. */
export type AomiRulePer = (typeof RULE_PERS)[number];

/** Where a rule applies. `send` goes only with an address place. */
export type AomiRulePlace =
  | { kind: "any_app" }
  | { kind: "app"; id: string }
  /** `id` is a Portfolio position's key without its wallet segment. */
  | { kind: "position"; app: string; id: string; label: string }
  | { kind: "address"; address: string }
  | { kind: "any_address" };

/**
 * One sentence of what the agent may do. `id`, `since` and `symbol` are the
 * server's: send them back untouched or leave them out.
 */
export type AomiRule = {
  id?: string;
  /** Left out (only without a limit): everything an app does. */
  action?: AomiRuleAction;
  /** A catalog id (`usdc`), or `<caip2>/<address>`. Left out: any token. */
  token?: string;
  /** `amount` is a decimal string in token units (`"200"`). Left out: no limit. */
  limit?: { amount: string; per: AomiRulePer };
  place: AomiRulePlace;
  /** CAIP-2 ids counted together; empty or left out is every chain. */
  chains?: string[];
  name?: string;
  /** Unix seconds when it stops. */
  until?: number;
  since?: number;
  symbol?: string;
};

/** A rule with what it counted so far. `held` is the part of `used` not final yet. */
export type AomiRuleView = {
  rule: AomiRule;
  /** `Uniswap · 200 USDC a day`. */
  label: string;
  sentence: string;
  used: string;
  held: string;
};

/** Who may loosen a wallet's rules: the owner on Aomi, or only a wallet's signature. */
export type AomiRuleAdmin = { kind: "aomi_managed" } | AomiRuleAdminWallet;

export type AomiRuleAdminWallet = {
  kind: "wallet";
  family: AomiWalletFamily;
  address: string;
};

const CHANGE_STATES = [
  "awaiting_admin",
  "applied",
  "declined",
  "expired",
  "superseded",
] as const;

/** A filed rule change, waiting for the admin or already decided. */
export type AomiRuleChange = {
  id: string;
  agent_wallet_id: string;
  wallet_name: string;
  /** `loosens` marks a line that gives the agent more. */
  lines: { text: string; loosens: boolean }[];
  state: (typeof CHANGE_STATES)[number];
  /** `agent:<connection key>` when the agent filed it, else `portal` or `cli`. */
  proposed_by: string;
  /** Unix seconds. */
  expires_at: number;
  /** Set when only this wallet's signature approves the change. */
  signer: AomiRuleAdminWallet | null;
  /** The exact UTF-8 text `signer` signs. */
  sign_message: string | null;
};

export type AomiWalletRules = {
  agent_wallet_id: string;
  wallet_name: string;
  /** 0 for a wallet whose rules never changed. */
  revision: number;
  rules: AomiRuleView[];
  admin: AomiRuleAdmin;
  /** The account's own wallets that may become the admin. */
  admin_wallets: AomiRuleAdminWallet[];
  /** Unix seconds while the agent stopped the wallet. */
  stopped_until: number | null;
  pending: AomiRuleChange | null;
  /** The caller's own connection's ask mode on this wallet. */
  ask_mode: AomiAskMode;
};

/** A field left out keeps its current value. `rules` is the full new list. */
export type AomiRulesChangeRequest = {
  /** The `revision` read; a moved one fails with `rules_changed`. */
  revision?: number;
  rules?: AomiRule[];
  admin?: AomiRuleAdmin;
  /** Connection keys to make Instant on this wallet. */
  instant?: string[];
};

/** `waiting`: the change is in `rules.pending` until the admin approves. */
export type AomiRulesChangeResult = {
  status: "applied" | "waiting" | "unchanged";
  rules: AomiWalletRules;
};

/** One thing the wallet did that its rules counted. */
export type AomiRuleHistoryLine = {
  at: number;
  action: AomiRuleAction;
  amount: string;
  symbol: string;
  /** `Uniswap`, or the address it went to. */
  place: string;
  chain: string;
  held: boolean;
};

export type AomiRuleCatalogApp = {
  id: string;
  label: string;
  chains: string[];
  /** What a rule for this app can say, besides `send`. */
  actions: AomiRuleAction[];
};

export type AomiRuleCatalogToken = {
  id: string;
  symbol: string;
  name: string;
  /** `token:<id>` or a URL. */
  icon: string | null;
  chains: string[];
};

/** The apps and tokens a rule can name. */
export type AomiRuleCatalog = {
  apps: AomiRuleCatalogApp[];
  tokens: AomiRuleCatalogToken[];
};

export const RULE_ASK_REASONS = [
  "over_rule",
  "no_rule",
  "new_address",
  "unknown_contract",
  "nothing_back",
  "lasting_approval",
  "signature",
  "unmeasured",
  "warning",
] as const;

/** One thing a request asks the owner about. `allow` is the rule that would let it go. */
export type AomiRuleAsk = {
  reason: (typeof RULE_ASK_REASONS)[number];
  title: string;
  detail: string;
  allow?: AomiRule;
};

/** A limited rule a request counts against, amounts in token units. */
export type AomiRuleLimitUse = {
  rule: string;
  label: string;
  symbol: string;
  limit: string;
  used: string;
  adds: string;
};

/** How the rules judged a commit's whole request; no asks: within rules. */
export type AomiCommitRules = {
  asks: AomiRuleAsk[];
  limits: AomiRuleLimitUse[];
};

/** A position a simulated request changed, in base units. */
export type AomiPositionChange = {
  app: string;
  id: string;
  label: string;
  chain: string;
  step?: number | null;
  side: "assets" | "debt";
  asset: string;
  symbol?: string | null;
  decimals?: number | null;
  before: string;
  after: string;
  /** Wallet tokens that stand for the position: their balance rows are this change again. */
  tokens?: string[];
  icon?: string | null;
};

export const RULE_ERROR_CODES = {
  walletNotFound: "agent_wallet_not_found",
  changeNotFound: "rules_change_not_found",
  /** The change was already approved, declined, replaced or expired. */
  changeNotOpen: "rules_change_not_open",
  /** The rules moved since they were read: read again and retry. */
  changed: "rules_changed",
  changePending: "rules_change_pending",
  /** The admin is a wallet: only its signature approves. */
  signatureRequired: "rules_signature_required",
  signatureInvalid: "rules_signature_invalid",
  /** A portal approval without a wallet signature needs a recent sign-in. */
  loginStale: "login_stale",
} as const;

/** Every REST path of the rules client. */
export const rulePaths = {
  wallet: (id: string) =>
    `/v1/account/agent-wallets/${encodeURIComponent(id)}/rules`,
  history: (id: string) =>
    `/v1/account/agent-wallets/${encodeURIComponent(id)}/rules/history`,
  propose: (id: string) =>
    `/v1/account/agent-wallets/${encodeURIComponent(id)}/rules/propose`,
  catalog: "/v1/account/rules/catalog",
  change: (id: string) => `/v1/account/rule-changes/${encodeURIComponent(id)}`,
  approve: (id: string) =>
    `/v1/account/rule-changes/${encodeURIComponent(id)}/approve`,
  decline: (id: string) =>
    `/v1/account/rule-changes/${encodeURIComponent(id)}/decline`,
} as const;

/** The portal page of a rule change. */
export const ruleChangePath = (id: string) =>
  `/rules/${encodeURIComponent(id)}`;

const PER_WORDS: Record<AomiRulePer, string> = {
  transaction: "per transaction",
  day: "a day",
  week: "a week",
  total: "in total",
};

/** `a day`, `per transaction`: how a rule reads its window. */
export const perWords = (per: AomiRulePer) => PER_WORDS[per];

/** A CAIP-2 chain as the owner reads it: `Base`, `Solana`. */
export function chainLabel(chain: string): string {
  const [namespace, reference] = chain.split(":");
  if (namespace === "solana") return "Solana";
  const known = SUPPORTED_CHAINS.find((item) => String(item.id) === reference);
  return known?.name ?? `Chain ${reference ?? chain}`;
}

/** Base units ("500000000") as a token amount ("0.5"), by string math. */
export function fromBaseUnits(amount: string, decimals: number): string {
  const negative = amount.startsWith("-");
  const digits = (negative ? amount.slice(1) : amount).padStart(
    decimals + 1,
    "0",
  );
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
  return `${negative ? "-" : ""}${fraction ? `${whole}.${fraction}` : whole}`;
}

/** What a position change moved, signed, in token units; null without decimals. */
export function positionDelta(
  change: Pick<AomiPositionChange, "before" | "after" | "decimals">,
): string | null {
  if (change.decimals == null) return null;
  try {
    const delta = BigInt(change.after) - BigInt(change.before);
    return fromBaseUnits(delta.toString(), change.decimals);
  } catch {
    return null;
  }
}

/**
 * The words of the button that saves an ask's `allow`: `Raise to 270 USDC a
 * day` over a rule, `Allow this address` for a new one, else `Allow this`.
 */
export function allowLabel(ask: AomiRuleAsk, symbol?: string): string | null {
  const rule = ask.allow;
  if (!rule) return null;
  if (ask.reason === "new_address") return "Allow this address";
  if (ask.reason === "over_rule" && rule.limit)
    return `Raise to ${rule.limit.amount} ${rule.symbol ?? symbol ?? ""} ${perWords(rule.limit.per)}`.replace(
      /\s+/g,
      " ",
    );
  return "Allow this";
}

/** `rules` with `rule` in place of the one with its id, or added. */
export function withRule(rules: readonly AomiRule[], rule: AomiRule): AomiRule[] {
  return rule.id && rules.some((held) => held.id === rule.id)
    ? rules.map((held) => (held.id === rule.id ? rule : held))
    : [...rules, rule];
}

/** `rules` without the one with this id. */
export const withoutRule = (rules: readonly AomiRule[], id: string) =>
  rules.filter((held) => held.id !== id);

/** How much of a rule's limit is used, 0 to 1; null without a limit or a window. */
export function ruleUse(view: Pick<AomiRuleView, "rule" | "used">) {
  const limit = Number(view.rule.limit?.amount);
  if (!limit || view.rule.limit?.per === "transaction") return null;
  return Math.min(Number(view.used) / limit, 1);
}

/** The commit's rule decision, when the backend sent one. */
export function commitRules(commit: unknown): AomiCommitRules | null {
  const rules = asRecord(asRecord(commit)?.rules);
  if (!rules) return null;
  return {
    asks: list(rules.asks, "rules.asks") as AomiRuleAsk[],
    limits: list(rules.limits, "rules.limits") as AomiRuleLimitUse[],
  };
}

/** The positions a simulation changed. */
export const simulationPositions = (simulation: unknown) =>
  list(
    asRecord(simulation)?.positions,
    "simulation.positions",
  ) as AomiPositionChange[];

const { invalid, family, list, text } = responseReader("rules");

function parseAdminWallet(value: unknown): AomiRuleAdminWallet {
  const record = asRecord(value);
  return {
    kind: "wallet",
    family: family(record?.family),
    address: text(record?.address, "admin.address"),
  };
}

function parseAdmin(value: unknown): AomiRuleAdmin {
  const kind = asRecord(value)?.kind;
  if (kind === "aomi_managed") return { kind };
  if (kind === "wallet") return parseAdminWallet(value);
  throw invalid(`unsupported admin: ${String(kind)}`);
}

function seconds(value: unknown, field: string): number {
  if (typeof value !== "number") throw invalid(`${field} must be a number`);
  return value;
}

export function parseRuleChange(value: unknown): AomiRuleChange {
  const record = asRecord(value);
  if (!record) throw invalid("change must be an object");
  const state = CHANGE_STATES.find((known) => known === record.state);
  if (!state) throw invalid(`unsupported change state: ${String(record.state)}`);
  return {
    id: text(record.id, "change.id"),
    agent_wallet_id: text(record.agent_wallet_id, "change.agent_wallet_id"),
    wallet_name: text(record.wallet_name, "change.wallet_name"),
    lines: list(record.lines, "change.lines").map((entry) => {
      const line = asRecord(entry);
      return { text: text(line?.text, "line.text"), loosens: line?.loosens === true };
    }),
    state,
    proposed_by: typeof record.proposed_by === "string" ? record.proposed_by : "",
    expires_at: seconds(record.expires_at, "change.expires_at"),
    signer: asRecord(record.signer) ? parseAdminWallet(record.signer) : null,
    sign_message:
      typeof record.sign_message === "string" ? record.sign_message : null,
  };
}

export function parseWalletRules(value: unknown): AomiWalletRules {
  const record = asRecord(value);
  if (!record) throw invalid("rules must be an object");
  return {
    agent_wallet_id: text(record.agent_wallet_id, "agent_wallet_id"),
    wallet_name: text(record.wallet_name, "wallet_name"),
    revision: seconds(record.revision, "revision"),
    rules: list(record.rules, "rules").map((entry) => {
      const view = asRecord(entry);
      const rule = asRecord(view?.rule);
      if (!rule || !asRecord(rule.place)) throw invalid("rule must have a place");
      return {
        rule: rule as AomiRule,
        label: text(view?.label, "rule.label"),
        sentence: text(view?.sentence, "rule.sentence"),
        used: text(view?.used, "rule.used"),
        held: text(view?.held, "rule.held"),
      };
    }),
    admin: parseAdmin(record.admin),
    admin_wallets: list(record.admin_wallets, "admin_wallets").map(
      parseAdminWallet,
    ),
    stopped_until: numberOrNull(record.stopped_until),
    pending: asRecord(record.pending) ? parseRuleChange(record.pending) : null,
    ask_mode: askModeOf(record.ask_mode),
  };
}

function parseChangeResult(value: unknown): AomiRulesChangeResult {
  const record = asRecord(value);
  const status = record?.status;
  if (status !== "applied" && status !== "waiting" && status !== "unchanged")
    throw invalid(`unsupported status: ${String(status)}`);
  return { status, rules: parseWalletRules(record?.rules) };
}

export function parseRuleCatalog(value: unknown): AomiRuleCatalog {
  const record = asRecord(value);
  const strings = (value: unknown, field: string) =>
    list(value, field).map((entry) => text(entry, field));
  return {
    apps: list(record?.apps, "apps").map((entry) => {
      const app = asRecord(entry);
      const id = text(app?.id, "app.id");
      return {
        id,
        label: typeof app?.label === "string" ? app.label : id,
        chains: strings(app?.chains, "app.chains"),
        actions: strings(app?.actions, "app.actions").filter(
          (action): action is AomiRuleAction =>
            (RULE_ACTIONS as readonly string[]).includes(action),
        ),
      };
    }),
    tokens: list(record?.tokens, "tokens").map((entry) => {
      const token = asRecord(entry);
      return {
        id: text(token?.id, "token.id"),
        symbol: text(token?.symbol, "token.symbol"),
        name: typeof token?.name === "string" ? token.name : "",
        icon: typeof token?.icon === "string" ? token.icon : null,
        chains: strings(token?.chains, "token.chains"),
      };
    }),
  };
}

/** An agent wallet's rules, the catalog they pick from, and rule changes. */
export class AccountRulesTransport {
  constructor(private readonly requestResponse: RequestResponse) {}

  /** The wallet's rules, its admin and any waiting change. */
  async get(
    agentWalletId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<AomiWalletRules> {
    return parseWalletRules(
      await this.request("GET", rulePaths.wallet(agentWalletId), options),
    );
  }

  /**
   * Change the rules, the admin or which connections are Instant. A change
   * that only takes power away answers `applied`; any other answers
   * `waiting`, with the change in `rules.pending`.
   */
  async change(
    agentWalletId: string,
    request: AomiRulesChangeRequest,
    options: { signal?: AbortSignal } = {},
  ): Promise<AomiRulesChangeResult> {
    return parseChangeResult(
      await this.request("POST", rulePaths.wallet(agentWalletId), {
        ...options,
        body: request,
      }),
    );
  }

  /**
   * Change the rules from what they are now: read, `build` the request,
   * write it at the revision read; once more when they moved meanwhile.
   */
  async revise(
    agentWalletId: string,
    build: (held: AomiWalletRules) => AomiRulesChangeRequest,
  ): Promise<AomiRulesChangeResult> {
    for (let attempt = 0; ; attempt += 1) {
      const held = await this.get(agentWalletId);
      try {
        return await this.change(agentWalletId, {
          ...build(held),
          revision: held.revision,
        });
      } catch (error) {
        if (
          attempt > 0 ||
          !(error instanceof AomiApiError) ||
          error.code !== RULE_ERROR_CODES.changed
        )
          throw error;
      }
    }
  }

  /** Add `rule`, or put it in place of the one with its id. */
  save(agentWalletId: string, rule: AomiRule) {
    return this.revise(agentWalletId, (held) => ({
      rules: withRule(
        held.rules.map((view) => view.rule),
        rule,
      ),
    }));
  }

  /** Remove the rule with this id. */
  remove(agentWalletId: string, id: string) {
    return this.revise(agentWalletId, (held) => ({
      rules: withoutRule(
        held.rules.map((view) => view.rule),
        id,
      ),
    }));
  }

  /** What the wallet did lately that its rules counted, newest first. */
  async history(
    agentWalletId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<AomiRuleHistoryLine[]> {
    const record = asRecord(
      await this.request("GET", rulePaths.history(agentWalletId), options),
    );
    return list(record?.history, "history") as AomiRuleHistoryLine[];
  }

  /** The apps and tokens a rule can name. */
  async catalog(
    options: { signal?: AbortSignal } = {},
  ): Promise<AomiRuleCatalog> {
    return parseRuleCatalog(
      await this.request("GET", rulePaths.catalog, options),
    );
  }

  /** One rule change by id, open or decided. */
  async getChange(
    changeId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<AomiRuleChange> {
    return parseRuleChange(
      await this.request("GET", rulePaths.change(changeId), options),
    );
  }

  /**
   * Approve a waiting change. When it names a `signer`, pass that wallet's
   * signature over `sign_message`. Without one, a portal session must have
   * signed in within the last 10 minutes (403 `login_stale`).
   */
  async approveChange(
    changeId: string,
    options: { signature?: string } = {},
  ): Promise<AomiWalletRules> {
    return parseWalletRules(
      await this.request("POST", rulePaths.approve(changeId), {
        body: options.signature ? { signature: options.signature } : {},
      }),
    );
  }

  /** Decline a waiting change; the rules stay as they are. */
  async declineChange(changeId: string): Promise<AomiWalletRules> {
    return parseWalletRules(
      await this.request("POST", rulePaths.decline(changeId), { body: {} }),
    );
  }

  private request(
    method: AomiHttpMethod,
    path: string,
    options?: AomiRequestOptions,
  ): Promise<unknown> {
    return walletRequest(this.requestResponse, method, path, options);
  }
}
