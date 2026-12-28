/**
 * An agent wallet's rules: what the agent may do without asking. A rule says
 * the agent may spend, take out, borrow or send up to an amount of a token,
 * per transaction, a day, a week or in total, at a place, on some chains.
 * What fits the rules goes; anything else asks the owner. A wallet starts
 * with one rule: any token, any app, no limit.
 *
 * Served by the backend, whose routes the generated client does not cover:
 *   - `GET  /v1/account/agent-wallets/:id/rules`          -> `AomiWalletRules`
 *   - `POST /v1/account/agent-wallets/:id/rules`          -> `AomiRulesChangeResult`
 *   - `GET  /v1/account/agent-wallets/:id/rules/history`  -> `AomiRuleHistoryLine[]`
 *   - `GET  /v1/account/rules/catalog`                    -> `AomiRuleCatalog`
 *   - `GET  /v1/account/rule-changes/:id`                 -> `AomiRuleChange`
 *   - `POST /v1/account/rule-changes/:id/approve|decline` -> `AomiWalletRules`
 * Writes are for the owner's own session: the portal or a CLI login.
 */
import { AomiApiError } from "../api-error";
import type { components } from "../generated/agent-v1/types";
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

const CHANGE_STATES = [
  "awaiting_owner",
  "applied",
  "declined",
  "expired",
  "superseded",
] as const;

/** One line of what a change does. `loosens` marks one that gives the agent more. */
export type AomiRuleChangeLine = {
  text: string;
  loosens: boolean;
  /** The rule as it is; null for a line that adds one, or is not about a rule. */
  before: AomiRule | null;
  /** The rule as it would be; null for a line that removes one. */
  after: AomiRule | null;
};

/** A filed rule change, waiting for the owner or already decided. */
export type AomiRuleChange = {
  id: string;
  agent_wallet_id: string;
  wallet_name: string;
  lines: AomiRuleChangeLine[];
  state: (typeof CHANGE_STATES)[number];
  /** `agent:<connection key>` when the agent filed it, else `portal` or `cli`. */
  proposed_by: string;
  /** Unix seconds. */
  expires_at: number;
};

export type AomiWalletRules = {
  agent_wallet_id: string;
  wallet_name: string;
  /** 0 for a wallet whose rules never changed. */
  revision: number;
  rules: AomiRuleView[];
  /** Unix seconds while the agent stopped the wallet. */
  stopped_until: number | null;
  pending: AomiRuleChange | null;
  /** The caller's own connection's ask mode on this wallet; only on a read. */
  ask_mode?: AomiAskMode;
};

/** A field left out keeps its current value. `rules` is the full new list. */
export type AomiRulesChangeRequest = {
  /** The `revision` read; a moved one fails with `rules_changed`. */
  revision?: number;
  rules?: AomiRule[];
};

/** Rules an app asks for: ones to add or put in place, ids to remove. */
export type AomiRulesProposal = { set?: AomiRule[]; remove?: string[] };

/** `waiting`: the change is in `rules.pending` until the owner approves. */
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

/** How the rules judged a commit's whole request; no asks: within rules. */
export type AomiCommitRules = components["schemas"]["CommitRules"];
/** One thing a request asks the owner about. `allow` is the rule that would let it go. */
export type AomiRuleAsk = AomiCommitRules["asks"][number];
/** A limited rule a request counts against, amounts in token units. */
export type AomiRuleLimitUse = AomiCommitRules["limits"][number];
/** A position a simulated request changed, in base units. */
export type AomiPositionChange =
  components["schemas"]["PipelinePositionChange"];

export const RULE_ERROR_CODES = {
  walletNotFound: "agent_wallet_not_found",
  changeNotFound: "rules_change_not_found",
  /** The change was already approved, declined, replaced or expired. */
  changeNotOpen: "rules_change_not_open",
  /** The rules moved since they were read: read again and retry. */
  changed: "rules_changed",
  changePending: "rules_change_pending",
} as const;

/** Every REST path of the rules client. */
export const rulePaths = {
  wallet: (id: string) =>
    `/v1/account/agent-wallets/${encodeURIComponent(id)}/rules`,
  propose: (id: string) =>
    `/v1/account/agent-wallets/${encodeURIComponent(id)}/rules/propose`,
  history: (id: string) =>
    `/v1/account/agent-wallets/${encodeURIComponent(id)}/rules/history`,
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
 * The words of the button that saves an ask's `allow` for good: `Raise to 270
 * USDC a day` over a rule, else `Always allow this address` or `Always allow
 * this`.
 */
export function allowLabel(ask: AomiRuleAsk, symbol?: string): string | null {
  const rule = ask.allow;
  if (!rule) return null;
  if (ask.reason === "new_address") return "Always allow this address";
  if (ask.reason === "over_rule" && rule.limit)
    return `Raise to ${rule.limit.amount} ${rule.symbol ?? symbol ?? ""} ${perWords(rule.limit.per)}`.replace(
      /\s+/g,
      " ",
    );
  return "Always allow this";
}

const PER_LATELY: Record<AomiRulePer, string> = {
  transaction: "per transaction",
  day: "today",
  week: "this week",
  total: "in total",
};

/** A limit line's place and window, from its label: `Aave · 200 USDC a day`
 * is `Aave` and `Aave today`. */
export function limitName({ label }: Pick<AomiRuleLimitUse, "label">) {
  const [place = label] = label.split(" · ");
  const per = RULE_PERS.find((per) => label.endsWith(PER_WORDS[per]));
  return { place, name: per ? `${place} ${PER_LATELY[per]}` : place };
}

/** What an ask is about, in a few words: `Over your Aave limit`, else its
 * title without what follows the dot (`New address`). */
export function askName(rules: AomiCommitRules, ask: AomiRuleAsk): string {
  if (ask.reason !== "over_rule") return ask.title.split(" · ")[0]!;
  const line = rules.limits.find(({ rule }) => rule === ask.allow?.id);
  const place = line && limitName(line).place;
  return place && place !== "Any app"
    ? `Over your ${place} limit`
    : "Over your limit";
}

/** `rules` with `rule` in place of the one with its id, or added. */
export function withRule(
  rules: readonly AomiRule[],
  rule: AomiRule,
): AomiRule[] {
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

const { invalid, list, text } = responseReader("rules");

function seconds(value: unknown, field: string): number {
  if (typeof value !== "number") throw invalid(`${field} must be a number`);
  return value;
}

function parseRule(value: unknown): AomiRule {
  const rule = asRecord(value);
  if (!rule || !asRecord(rule.place)) throw invalid("rule must have a place");
  return rule as AomiRule;
}

export function parseRuleChange(value: unknown): AomiRuleChange {
  const record = asRecord(value);
  if (!record) throw invalid("change must be an object");
  const state = CHANGE_STATES.find((known) => known === record.state);
  if (!state)
    throw invalid(`unsupported change state: ${String(record.state)}`);
  return {
    id: text(record.id, "change.id"),
    agent_wallet_id: text(record.agent_wallet_id, "change.agent_wallet_id"),
    wallet_name: text(record.wallet_name, "change.wallet_name"),
    lines: list(record.lines, "change.lines").map((entry) => {
      const line = asRecord(entry);
      return {
        text: text(line?.text, "line.text"),
        loosens: line?.loosens === true,
        before: line?.before ? parseRule(line.before) : null,
        after: line?.after ? parseRule(line.after) : null,
      };
    }),
    state,
    proposed_by:
      typeof record.proposed_by === "string" ? record.proposed_by : "",
    expires_at: seconds(record.expires_at, "change.expires_at"),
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
      return {
        rule: parseRule(view?.rule),
        label: text(view?.label, "rule.label"),
        sentence: text(view?.sentence, "rule.sentence"),
        used: text(view?.used, "rule.used"),
        held: text(view?.held, "rule.held"),
      };
    }),
    stopped_until: numberOrNull(record.stopped_until),
    pending: asRecord(record.pending) ? parseRuleChange(record.pending) : null,
    ...(record.ask_mode ? { ask_mode: askModeOf(record.ask_mode) } : {}),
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

  /** The wallet's rules and any waiting change. */
  async get(
    agentWalletId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<AomiWalletRules> {
    return parseWalletRules(
      await this.request("GET", rulePaths.wallet(agentWalletId), options),
    );
  }

  /**
   * Change the rules. A change that only takes power away answers `applied`;
   * any other answers `waiting`, with the change in `rules.pending`.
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
   * Add `rule` to the rules as read in `held`, or put it in place of the one
   * with its id. Fails with `rules_changed` when they moved since.
   */
  save(held: AomiWalletRules, rule: AomiRule) {
    return this.write(held, (rules) => withRule(rules, rule));
  }

  /** Remove the rule with this id from the rules as read in `held`. */
  remove(held: AomiWalletRules, id: string) {
    return this.write(held, (rules) => withoutRule(rules, id));
  }

  /**
   * Save the rule that lets a reviewed request go: a new one, or the limit the
   * request went over (one of the review's `limits`), raised. Fails with
   * `rules_changed` when that limit is no longer the one reviewed.
   */
  async allow(
    agentWalletId: string,
    allow: AomiRule,
    limits: readonly AomiRuleLimitUse[],
  ): Promise<AomiRulesChangeResult> {
    const held = await this.get(agentWalletId);
    // An ended rule covers nothing, so the review did not count it.
    const now = held.rules.find(
      ({ rule: { id, until } }) =>
        id === allow.id && (until === undefined || until > Date.now() / 1000),
    )?.rule;
    const reviewed = limits.find((line) => line.rule === allow.id);
    if (
      Boolean(now) !== Boolean(reviewed) ||
      now?.limit?.amount !== reviewed?.limit
    )
      throw new AomiApiError(
        409,
        RULE_ERROR_CODES.changed,
        "The rules changed since this request was reviewed",
      );
    return this.save(held, now ? { ...now, limit: allow.limit } : allow);
  }

  private write(
    held: AomiWalletRules,
    edit: (rules: AomiRule[]) => AomiRule[],
  ) {
    return this.change(held.agent_wallet_id, {
      rules: edit(held.rules.map(({ rule }) => rule)),
      revision: held.revision,
    });
  }

  /**
   * Ask the owner for a change, from an app the owner signed in to. Only the
   * owner's own session may `change` rules. Answers as `change` does.
   */
  async propose(
    agentWalletId: string,
    proposal: AomiRulesProposal,
  ): Promise<AomiRulesChangeResult> {
    return parseChangeResult(
      await this.request("POST", rulePaths.propose(agentWalletId), {
        body: proposal,
      }),
    );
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

  /** Approve a waiting change. */
  async approveChange(changeId: string): Promise<AomiWalletRules> {
    return parseWalletRules(
      await this.request("POST", rulePaths.approve(changeId), { body: {} }),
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
