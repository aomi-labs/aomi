/**
 * An agent wallet's rules: what its agent may do without asking. Limits count
 * a token everywhere, in one app or to one address; each app and address runs
 * by itself or asks every time. New addresses and unknown contracts always ask.
 *
 * The server writes every sentence about a rule. A client shows its `text`.
 *
 *   - `GET  /v1/account/wallets/:id/rules`          -> `AomiRules`
 *   - `POST /v1/account/wallets/:id/rules`          -> `AomiRulesResult`
 *   - `POST /v1/account/wallets/:id/rules/preview`  -> `AomiRulesPreview`
 *   - `POST /v1/account/wallets/:id/rules/propose`  -> `AomiRulesResult`
 *   - `GET  /v1/account/wallets/:id/rules/changes`  -> `AomiRuleChanges`
 *   - `GET  /v1/account/rules/catalog`              -> `AomiRuleCatalog`
 *   - `GET  /v1/account/rule-changes/:id`           -> `AomiRuleChange`
 *   - `POST /v1/account/rule-changes/:id`           -> `AomiRulesResult`
 *
 * Only the owner's own session saves rules and answers a change: the Portal,
 * or a CLI that signs in with the owner's own key. Every other connection, an
 * `aomi login` too, proposes and gives the owner a link.
 */
import type { components } from "../generated/agent-v1/types";
import { addressKey } from "../trace/portfolio";
import { asRecord, numberOrNull, responseReader } from "../internal/record";
import type { AomiHttpMethod, AomiRequestOptions } from "../types";
import { askModeOf, type AomiAskMode } from "./ask-modes";
import { rulePaths } from "./rule-paths";
import { walletRequest, type RequestResponse } from "./wallets";

/** `run`: trades there go by themselves. `ask`: each one asks the owner. */
export type AomiRuleAccess = "run" | "ask";

export const RULE_ACTIONS = ["spend", "take_out", "borrow", "send"] as const;
export type AomiRuleAction = (typeof RULE_ACTIONS)[number];

export const RULE_PERS = ["transaction", "day", "week", "total"] as const;
/** Days start at 00:00 UTC, weeks on Monday. */
export type AomiRulePer = (typeof RULE_PERS)[number];

/** At most `amount` of one token, over one window. */
export type AomiRuleLimit = {
  id: string;
  action: AomiRuleAction;
  /** A catalog id (`usdc`), else the token's asset id. */
  token: string;
  /** Token units: `"200"` is 200 USDC. */
  amount: string;
  per: AomiRulePer;
  /** One market inside the app. Left out: all of them. */
  position?: string;
  /** Unix seconds. The server's. */
  since: number;
};

/** One app or one address, with the chains its access and limits hold on. */
export type AomiRuleEntry<Limit = AomiRuleLimit> = {
  /** The app's id, or the address. */
  who: string;
  name?: string;
  /** CAIP-2 ids; never empty. */
  chains: string[];
  access: AomiRuleAccess;
  limits: Limit[];
};

export type AomiWalletRules<Limit = AomiRuleLimit> = {
  /** Count what is spent and sent on every chain together. */
  everywhere: Limit[];
  apps: AomiRuleEntry<Limit>[];
  addresses: AomiRuleEntry<Limit>[];
  /** Supported apps without a row. */
  other_apps: AomiRuleAccess;
};

/** A limit as a client sends it. Without an `id` it is new. */
export type AomiRuleLimitDraft = Omit<AomiRuleLimit, "id" | "since"> & {
  id?: string;
};

/** The full new rules, made for the `revision` that was read. */
export type AomiRulesDraft = {
  revision: number;
  rules: AomiWalletRules<AomiRuleLimitDraft>;
};

/** What a connection asks for: new rules, Instant for itself, or both. */
export type AomiRulesProposal = (
  | AomiRulesDraft
  | { revision?: undefined; rules?: undefined; instant_here: true }
) & {
  /** Sign what fits the rules at once. Always waits for the owner. */
  instant_here?: true;
};

/** Which chains do something about a row. Empty: only Aomi does. */
export type AomiRuleAccessCover = {
  value: AomiRuleAccess;
  /** `Runs without asking`. */
  text: string;
  on_chain: string[];
  /** The owner has to sign there first. */
  waiting: string[];
  /** Here the owner signs every trade. */
  you_sign: string[];
};

export type AomiRuleLimitCover = {
  id: string;
  /** `Spend 100 USDC a week`. */
  text: string;
  /** Left out for a limit on each transaction, as is `left`. */
  used?: string;
  left?: string;
  on_chain: string[];
  waiting: string[];
  /** What each chain counted itself, read there. A chain that wasn't read is
   * missing. */
  per_chain?: AomiRuleChainUse[];
};

export type AomiRuleChainUse = {
  chain: string;
  used: string;
  left: string;
  /** When the chain was read (Unix seconds). */
  read_at: number;
};

type RuleRowCover = {
  name?: string;
  chains: string[];
  access: AomiRuleAccessCover;
  limits: AomiRuleLimitCover[];
};
export type AomiRuleAppCover = RuleRowCover & { app: string; name: string };
export type AomiRuleAddressCover = RuleRowCover & { address: string };

/** The rules in words, with what they counted. Same rows and order as the rules. */
export type AomiRuleCoverage = {
  everywhere: AomiRuleLimitCover[];
  apps: AomiRuleAppCover[];
  addresses: AomiRuleAddressCover[];
  other_apps: AomiRuleAccessCover;
  /** Chains that could not be read. */
  unread: string[];
};

/** One thing the owner signs on one chain for a rule. */
export type AomiRuleSignature = {
  chain: string;
  part: "spending" | "apps" | "roles";
  text: string;
};

/** One line of what a change does: as a sentence, and the same in parts. */
export type AomiRuleChangeLine = {
  /** `Aave limit on Base: 150 to 100 USDC a week`. */
  text: string;
  /** The agent may do more. */
  looser: boolean;
  /** `Aave limit`. */
  title: string;
  /** `Everywhere`, `Base` or `3 chains`. */
  place: string;
  /** `150`; null when there was nothing before. */
  from: string | null;
  /** `100 USDC a week`, `Added` or `Removed`. */
  to: string;
  /** Whose logo it has. Empty: a plain icon. */
  mark: {
    app?: string;
    token?: string;
    address?: string;
    /** Protection went on or off: a shield. */
    protection?: true;
  };
};

export type AomiRuleChange = {
  id: string;
  wallet: { id: string; name: string };
  state: "waiting" | "applied" | "declined" | "expired" | "replaced";
  by: { kind: "owner" | "agent"; name: string };
  /** The revision it was made for. */
  base: number;
  /** Unix seconds, as are the other times. */
  made_at: number;
  expires_at: number | null;
  decided_at: number | null;
  lines: AomiRuleChangeLine[];
  sign: AomiRuleSignature[];
};

/** Newest first. `next` is the `before` of the following page. */
export type AomiRuleChanges = {
  changes: AomiRuleChange[];
  next: string | null;
};

export type AomiRules = {
  /** The calling connection's own, on this wallet. */
  ask_mode?: AomiAskMode;
  wallet: {
    id: string;
    name: string;
    standing: "active" | "paused" | "archived";
  };
  /** 0 for a wallet whose rules never changed. */
  revision: number;
  rules: AomiWalletRules;
  coverage: AomiRuleCoverage;
  /** The one change that waits for the owner. */
  waiting: AomiRuleChange | null;
  /** Unix seconds each protected chain was last read. */
  read_at: Record<string, number>;
};

/** `waiting`: the change is in `rules.waiting` until the owner answers. */
export type AomiRulesResult = {
  status: "applied" | "waiting" | "unchanged";
  rules: AomiRules;
  sign: AomiRuleSignature[];
};

/** What a draft would do. Nothing is saved. */
export type AomiRulesPreview = {
  direction: "same" | "tighter" | "looser" | "both";
  lines: AomiRuleChangeLine[];
  /** What the form has to say before it saves. */
  notes: string[];
  sign: AomiRuleSignature[];
};

export type AomiRuleCatalogMarket = {
  id: string;
  name: string;
  chains: string[];
};
export type AomiRuleCatalogApp = {
  id: string;
  name: string;
  icon: string | null;
  chains: string[];
  actions: AomiRuleAction[];
  markets: AomiRuleCatalogMarket[];
  /** The chains that can check this app themselves. */
  protectable: string[];
};
export type AomiRuleCatalogToken = {
  id: string;
  symbol: string;
  name: string;
  icon: string | null;
  chains: string[];
};
export type AomiRuleCatalogChain = {
  id: string;
  name: string;
  protectable: boolean;
};

/** The apps, tokens and chains a rule can name. */
export type AomiRuleCatalog = {
  apps: AomiRuleCatalogApp[];
  tokens: AomiRuleCatalogToken[];
  chains: AomiRuleCatalogChain[];
};

/** How the rules judged a commit's whole request. */
export type AomiCommitRules = components["schemas"]["CommitRules"];

export type AomiRuleMove = AomiCommitRules["moves"][number];

/**
 * What a trade with a loan that is paid back at once comes to. Empty when its
 * steps have to say it: no such loan, a server that doesn't tell, or a trade
 * the rules don't know all of.
 */
export const loanResult = (
  rules: AomiCommitRules | null | undefined,
): AomiRuleMove[] =>
  // An older server leaves `moves` out.
  rules?.loans?.length && rules.coverage === "full" ? (rules.moves ?? []) : [];

type Moved = {
  asset: string;
  amount: string;
  direction?: "in" | "out" | null;
  account?: string | null;
  chainId?: number | null;
  cluster?: string | null;
  tokenId?: string | null;
};

/**
 * What is left of `changes` when what goes out and comes back is taken off,
 * one per asset, in the order they first move. Undefined when an amount or a
 * direction can't be read: then the steps have to say it.
 */
export function netChanges<T extends Moved>(
  changes: readonly T[],
): T[] | undefined {
  const net = new Map<string, { first: T; sum: bigint }>();
  for (const change of changes) {
    const { asset, amount, direction, account, chainId, cluster, tokenId } =
      change;
    if (!direction || !/^\d+$/.test(amount)) return undefined;
    const key = JSON.stringify([asset, account, chainId, cluster, tokenId]);
    const held = net.get(key) ?? { first: change, sum: BigInt(0) };
    held.sum += direction === "in" ? BigInt(amount) : -BigInt(amount);
    net.set(key, held);
  }
  return [...net.values()].flatMap(({ first, sum }) =>
    sum === BigInt(0)
      ? []
      : [
          {
            ...first,
            direction: sum > BigInt(0) ? ("in" as const) : ("out" as const),
            amount: String(sum > BigInt(0) ? sum : -sum),
          },
        ],
  );
}

/** One reason a trade does not run by itself, and who can settle it. */
export type AomiRuleReason = AomiCommitRules["reasons"][number];
/** A limit a trade counts toward, amounts in token units. */
export type AomiRuleCheck = AomiCommitRules["checks"][number];
/** An app a trade uses, and whether it may run there without asking. */
export type AomiRuleAccessCheck = AomiCommitRules["access"][number];
/** A position a simulated request changed, in base units. */
export type AomiPositionChange =
  components["schemas"]["PipelinePositionChange"];

export const RULE_ERROR_CODES = {
  /** The rules moved since they were read: read again and show them again. */
  changed: "rules_changed",
  unchanged: "rules_unchanged",
  changeNotFound: "rule_change_not_found",
  /** The change was already approved, declined or replaced. */
  changeNotOpen: "rule_change_not_open",
  changeExpired: "rule_change_expired",
  walletNotFound: "wallet_not_found",
  walletArchived: "wallet_archived",
  tooMany: "rules_too_many",
  twice: "rules_twice",
  action: "rules_action_place_mismatch",
  amount: "rules_amount_invalid",
  token: "rules_token_missing",
  position: "rules_position_place_mismatch",
  chain: "rules_chain_invalid",
  address: "rules_address_invalid",
  addressChain: "rules_address_chain_mismatch",
  name: "rules_name_too_long",
} as const;

const PER_WORDS: Record<AomiRulePer, string> = {
  transaction: "per transaction",
  day: "a day",
  week: "a week",
  total: "in total",
};

/** `a day`, `per transaction`: a window as a choice in a menu. */
export const perWords = (per: AomiRulePer): string => PER_WORDS[per] ?? per;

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

/** The rules as read, ready to edit and send back. */
export function rulesDraft({
  revision,
  rules,
}: Pick<AomiRules, "revision" | "rules">): AomiRulesDraft {
  const limits = (held: AomiRuleLimit[]): AomiRuleLimitDraft[] =>
    held.map(({ since: _since, ...limit }) => limit);
  const rows = (held: AomiRuleEntry[]) =>
    held.map((entry) => ({ ...entry, limits: limits(entry.limits) }));
  return {
    revision,
    rules: {
      everywhere: limits(rules.everywhere),
      apps: rows(rules.apps),
      addresses: rows(rules.addresses),
      other_apps: rules.other_apps,
    },
  };
}

/** Where a limit stands. */
export type AomiRulePlace =
  | { kind: "everywhere" }
  | { kind: "app" | "address"; who: string };

/** The place of the limit with this id; null once it is gone. */
export function limitPlace(
  { everywhere, apps, addresses }: AomiWalletRules<{ id?: string }>,
  id: string,
): AomiRulePlace | null {
  const has = (limits: { id?: string }[]) =>
    limits.some((limit) => limit.id === id);
  if (has(everywhere)) return { kind: "everywhere" };
  const app = apps.find((entry) => has(entry.limits));
  if (app) return { kind: "app", who: app.who };
  const address = addresses.find((entry) => has(entry.limits));
  return address ? { kind: "address", who: address.who } : null;
}

/** How much of a limit is used, 0 to 1; null for one on each transaction. */
export function limitUse(
  limit: Pick<AomiRuleLimit, "amount">,
  { used }: Pick<AomiRuleLimitCover, "used">,
): number | null {
  if (used === undefined) return null;
  const amount = Number(limit.amount);
  return amount > 0 ? Math.min(Number(used) / amount, 1) : 1;
}

const { invalid, list, text } = responseReader("rules");

function record(value: unknown, field: string): Record<string, unknown> {
  const found = asRecord(value);
  if (!found) throw invalid(`${field} must be an object`);
  return found;
}
function count(value: unknown, field: string): number {
  if (typeof value !== "number") throw invalid(`${field} must be a number`);
  return value;
}
const optional = (value: unknown) =>
  typeof value === "string" ? value : undefined;
const orNull = (value: unknown) => optional(value) ?? null;
const strings = (value: unknown, field: string) =>
  list(value, field).map((entry) => text(entry, field));
/** A word of a closed list. One from a newer server stays as it came. */
const word = <T extends string>(value: unknown, field: string) =>
  text(value, field) as T;

function parseLimit(value: unknown): AomiRuleLimit {
  const limit = record(value, "limit");
  const position = optional(limit.position);
  return {
    id: text(limit.id, "limit.id"),
    action: word(limit.action, "limit.action"),
    token: text(limit.token, "limit.token"),
    amount: text(limit.amount, "limit.amount"),
    per: word(limit.per, "limit.per"),
    ...(position === undefined ? {} : { position }),
    since: count(limit.since, "limit.since"),
  };
}

function parseEntry(value: unknown): AomiRuleEntry {
  const entry = record(value, "row");
  const name = optional(entry.name);
  return {
    who: text(entry.who, "row.who"),
    ...(name === undefined ? {} : { name }),
    chains: strings(entry.chains, "row.chains"),
    access: word(entry.access, "row.access"),
    limits: list(entry.limits, "row.limits").map(parseLimit),
  };
}

function parseAccessCover(value: unknown): AomiRuleAccessCover {
  const cover = record(value, "access");
  return {
    value: word(cover.value, "access.value"),
    text: text(cover.text, "access.text"),
    on_chain: strings(cover.on_chain, "access.on_chain"),
    waiting: strings(cover.waiting, "access.waiting"),
    you_sign: strings(cover.you_sign, "access.you_sign"),
  };
}

function parseLimitCover(value: unknown): AomiRuleLimitCover {
  const cover = record(value, "limit");
  const used = optional(cover.used);
  const left = optional(cover.left);
  return {
    id: text(cover.id, "limit.id"),
    text: text(cover.text, "limit.text"),
    ...(used === undefined ? {} : { used }),
    ...(left === undefined ? {} : { left }),
    on_chain: strings(cover.on_chain, "limit.on_chain"),
    waiting: strings(cover.waiting, "limit.waiting"),
    ...(cover.per_chain == null
      ? {}
      : {
          per_chain: list(cover.per_chain, "limit.per_chain").map((value) => {
            const use = record(value, "limit.per_chain");
            return {
              chain: text(use.chain, "limit.per_chain.chain"),
              used: text(use.used, "limit.per_chain.used"),
              left: text(use.left, "limit.per_chain.left"),
              read_at: Number(use.read_at),
            };
          }),
        }),
  };
}

function parseRowCover(row: Record<string, unknown>) {
  return {
    chains: strings(row.chains, "row.chains"),
    access: parseAccessCover(row.access),
    limits: list(row.limits, "row.limits").map(parseLimitCover),
  };
}

/** Every row of `rules` needs its words: a missing one would hide a rule. */
function parseCoverage(value: unknown, rules: AomiWalletRules) {
  const cover = record(value, "coverage");
  const coverage: AomiRuleCoverage = {
    everywhere: list(cover.everywhere, "everywhere").map(parseLimitCover),
    apps: list(cover.apps, "apps").map((value) => {
      const row = record(value, "app");
      const app = text(row.app, "app.app");
      return { app, name: optional(row.name) ?? app, ...parseRowCover(row) };
    }),
    addresses: list(cover.addresses, "addresses").map((value) => {
      const row = record(value, "address");
      const name = optional(row.name);
      return {
        address: text(row.address, "address.address"),
        ...(name === undefined ? {} : { name }),
        ...parseRowCover(row),
      };
    }),
    other_apps: parseAccessCover(cover.other_apps),
    unread: strings(cover.unread, "unread"),
  };
  const ids = (limits: { id: string }[]) => limits.map(({ id }) => id).join();
  const same = [
    [ids(rules.everywhere), ids(coverage.everywhere)],
    [
      rules.apps.map((row) => `${row.who}:${ids(row.limits)}`).join("|"),
      coverage.apps.map((row) => `${row.app}:${ids(row.limits)}`).join("|"),
    ],
    [
      rules.addresses.map((row) => `${row.who}:${ids(row.limits)}`).join("|"),
      coverage.addresses
        .map((row) => `${row.address}:${ids(row.limits)}`)
        .join("|"),
    ],
  ].every(([held, covered]) => held === covered);
  if (!same) throw invalid("coverage must have the rows of rules");
  return coverage;
}

const parseSignatures = (value: unknown): AomiRuleSignature[] =>
  list(value, "sign").map((entry) => {
    const sign = record(entry, "sign");
    return {
      chain: text(sign.chain, "sign.chain"),
      part: word(sign.part, "sign.part"),
      text: text(sign.text, "sign.text"),
    };
  });

const parseLines = (value: unknown): AomiRuleChangeLine[] =>
  list(value, "lines").map((entry) => {
    const line = record(entry, "line");
    const mark = record(line.mark, "line.mark");
    const app = optional(mark.app);
    const token = optional(mark.token);
    const address = optional(mark.address);
    return {
      text: text(line.text, "line.text"),
      looser: line.looser === true,
      title: text(line.title, "line.title"),
      place: text(line.place, "line.place"),
      from: orNull(line.from),
      to: text(line.to, "line.to"),
      mark: {
        ...(app === undefined ? {} : { app }),
        ...(token === undefined ? {} : { token }),
        ...(address === undefined ? {} : { address }),
        ...(mark.protection === true ? { protection: true as const } : {}),
      },
    };
  });

export function parseRuleChange(value: unknown): AomiRuleChange {
  const change = record(value, "change");
  const wallet = record(change.wallet, "change.wallet");
  const by = record(change.by, "change.by");
  return {
    id: text(change.id, "change.id"),
    wallet: {
      id: text(wallet.id, "wallet.id"),
      name: text(wallet.name, "wallet.name"),
    },
    state: word(change.state, "change.state"),
    by: { kind: word(by.kind, "by.kind"), name: text(by.name, "by.name") },
    base: count(change.base, "change.base"),
    made_at: count(change.made_at, "change.made_at"),
    expires_at: numberOrNull(change.expires_at),
    decided_at: numberOrNull(change.decided_at),
    lines: parseLines(change.lines),
    sign: parseSignatures(change.sign),
  };
}

export function parseRules(value: unknown): AomiRules {
  const response = record(value, "rules");
  const wallet = record(response.wallet, "wallet");
  const held = record(response.rules, "rules.rules");
  const rules: AomiWalletRules = {
    everywhere: list(held.everywhere, "everywhere").map(parseLimit),
    apps: list(held.apps, "apps").map(parseEntry),
    addresses: list(held.addresses, "addresses").map(parseEntry),
    other_apps: word(held.other_apps, "other_apps"),
  };
  return {
    ...(response.ask_mode === undefined
      ? {}
      : { ask_mode: askModeOf(response.ask_mode) }),
    wallet: {
      id: text(wallet.id, "wallet.id"),
      name: text(wallet.name, "wallet.name"),
      standing: word(wallet.standing, "wallet.standing"),
    },
    revision: count(response.revision, "revision"),
    rules,
    coverage: parseCoverage(response.coverage, rules),
    waiting: response.waiting ? parseRuleChange(response.waiting) : null,
    read_at: Object.fromEntries(
      Object.entries(asRecord(response.read_at) ?? {}).map(([chain, at]) => [
        chain,
        count(at, "read_at"),
      ]),
    ),
  };
}

function parseResult(value: unknown): AomiRulesResult {
  const result = record(value, "result");
  const { status } = result;
  if (status !== "applied" && status !== "waiting" && status !== "unchanged")
    throw invalid(`unsupported status: ${String(status)}`);
  return {
    status,
    rules: parseRules(result.rules),
    sign: parseSignatures(result.sign),
  };
}

function parsePreview(value: unknown): AomiRulesPreview {
  const preview = record(value, "preview");
  return {
    direction: word(preview.direction, "direction"),
    lines: parseLines(preview.lines),
    notes: strings(preview.notes, "notes"),
    sign: parseSignatures(preview.sign),
  };
}

export function parseRuleCatalog(value: unknown): AomiRuleCatalog {
  const catalog = record(value, "catalog");
  return {
    apps: list(catalog.apps, "apps").map((entry) => {
      const app = record(entry, "app");
      const id = text(app.id, "app.id");
      return {
        id,
        name: optional(app.name) ?? id,
        icon: orNull(app.icon),
        chains: strings(app.chains, "app.chains"),
        // A form can't offer an action it has no words for.
        actions: strings(app.actions, "app.actions").filter(
          (action): action is AomiRuleAction =>
            (RULE_ACTIONS as readonly string[]).includes(action),
        ),
        markets: list(app.markets, "app.markets").map((entry) => {
          const market = record(entry, "market");
          const id = text(market.id, "market.id");
          return {
            id,
            name: optional(market.name) ?? id,
            chains: strings(market.chains, "market.chains"),
          };
        }),
        protectable: strings(app.protectable, "app.protectable"),
      };
    }),
    tokens: list(catalog.tokens, "tokens").map((entry) => {
      const token = record(entry, "token");
      return {
        id: text(token.id, "token.id"),
        symbol: text(token.symbol, "token.symbol"),
        name: optional(token.name) ?? "",
        icon: orNull(token.icon),
        chains: strings(token.chains, "token.chains"),
      };
    }),
    chains: list(catalog.chains, "chains").map((entry) => {
      const chain = record(entry, "chain");
      const id = text(chain.id, "chain.id");
      return {
        id,
        name: optional(chain.name) ?? id,
        protectable: chain.protectable === true,
      };
    }),
  };
}

/** Two decimal amounts added digit by digit: a token can have 18 decimals. */
export function addAmounts(a: string, b: string): string {
  const [left, right] = [a, b].map((amount) => amount.split("."));
  const places = Math.max(left![1]?.length ?? 0, right![1]?.length ?? 0);
  const whole = ([digits = "0", fraction = ""]: string[]) =>
    BigInt(digits + fraction.padEnd(places, "0"));
  const total = (whole(left!) + whole(right!))
    .toString()
    .padStart(places + 1, "0");
  const cut = total.length - places;
  const fraction = total.slice(cut).replace(/0+$/, "");
  return total.slice(0, cut) + (fraction && `.${fraction}`);
}

/** Whether two addresses are the same one: EVM in any case, Solana exactly. */
export const sameRuleAddress = (a: string, b: string): boolean =>
  addressKey(a) === addressKey(b);

type Signal = { signal?: AbortSignal };

/** An agent wallet's rules, their changes, and the catalog they pick from. */
export class AccountRulesTransport {
  constructor(private readonly requestResponse: RequestResponse) {}

  async get(walletId: string, options: Signal = {}): Promise<AomiRules> {
    return parseRules(
      await this.request("GET", rulePaths.wallet(walletId), options),
    );
  }

  /**
   * Save the full new rules, as their owner. Edit what `rulesDraft` gives.
   * Fails with `rules_changed` when the rules moved since they were read.
   */
  async save(
    walletId: string,
    draft: AomiRulesDraft,
    options: Signal = {},
  ): Promise<AomiRulesResult> {
    return parseResult(
      await this.request("POST", rulePaths.wallet(walletId), {
        ...options,
        body: draft,
      }),
    );
  }

  /** What saving this draft would change, for a form. */
  async preview(
    walletId: string,
    draft: AomiRulesDraft,
    options: Signal = {},
  ): Promise<AomiRulesPreview> {
    return parsePreview(
      await this.request("POST", rulePaths.preview(walletId), {
        ...options,
        body: draft,
      }),
    );
  }

  /**
   * Change the rules from an app the owner signed in to. A stricter change
   * answers `applied`; any other answers `waiting` for the owner, who finds it
   * at `ruleChangePath(result.rules.waiting.id)`.
   */
  async propose(
    walletId: string,
    proposal: AomiRulesProposal,
    options: Signal = {},
  ): Promise<AomiRulesResult> {
    return parseResult(
      await this.request("POST", rulePaths.propose(walletId), {
        ...options,
        body: proposal,
      }),
    );
  }

  /** A page of the changes made and asked for, newest first. */
  async changes(
    walletId: string,
    { before, ...options }: Signal & { before?: string } = {},
  ): Promise<AomiRuleChanges> {
    const page = record(
      await this.request("GET", rulePaths.changes(walletId), {
        ...options,
        query: before ? { before } : undefined,
      }),
      "changes",
    );
    return {
      changes: list(page.changes, "changes").map(parseRuleChange),
      next: orNull(page.next),
    };
  }

  /** The apps, tokens and chains a rule can name. */
  async catalog(options: Signal = {}): Promise<AomiRuleCatalog> {
    return parseRuleCatalog(
      await this.request("GET", rulePaths.catalog, options),
    );
  }

  /** One rule change, open or decided. */
  async getChange(
    changeId: string,
    options: Signal = {},
  ): Promise<AomiRuleChange> {
    return parseRuleChange(
      await this.request("GET", rulePaths.change(changeId), options),
    );
  }

  /** Answer a waiting change, as its owner. A declined one changes no rule. */
  async answerChange(
    changeId: string,
    answer: "approve" | "decline",
  ): Promise<AomiRulesResult> {
    return parseResult(
      await this.request("POST", rulePaths.change(changeId), {
        body: { answer },
      }),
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
