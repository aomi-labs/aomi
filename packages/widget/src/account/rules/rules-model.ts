import {
  limitUse,
  shortAddress,
  tokenChainLabel,
  type AomiRuleAccessCover,
  type AomiRuleAction,
  type AomiRuleCatalog,
  type AomiRuleEntry,
  type AomiRuleLimit,
  type AomiRuleLimitCover,
  type AomiRuleLimitDraft,
  type AomiRules,
  type AomiRulesDraft,
} from "@aomi-labs/client";

/** A limit at least this used is near it. */
export const NEAR = 0.8;

/** A limit and what the server says of it. */
export type LimitView = { limit: AomiRuleLimit; cover: AomiRuleLimitCover };
/** An app or an address with its limits, the fullest first. */
export type EntryView = {
  kind: "app" | "address";
  entry: AomiRuleEntry;
  name: string;
  access: AomiRuleAccessCover;
  limits: LimitView[];
};
export type Entries = AomiRulesDraft["rules"]["apps"];
export type RulesEdit = (
  rules: AomiRulesDraft["rules"],
) => AomiRulesDraft["rules"];

const pair = (
  limits: AomiRuleLimit[],
  covers: AomiRuleLimitCover[],
): LimitView[] => limits.map((limit, at) => ({ limit, cover: covers[at]! }));

const used = ({ limit, cover }: LimitView) => limitUse(limit, cover) ?? 0;
/** What the owner has to do something about comes first, then what is almost used up. */
const byNeed = (
  [aWaits, aUsed]: readonly [boolean, number],
  [bWaits, bUsed]: readonly [boolean, number],
) => Number(bWaits) - Number(aWaits) || bUsed - aUsed;
const need = (view: LimitView) =>
  [view.cover.waiting.length > 0, used(view)] as const;
const sortLimits = (limits: LimitView[]) =>
  limits.sort((a, b) => byNeed(need(a), need(b)));

export const everywhereLimits = ({ rules, coverage }: AomiRules) =>
  sortLimits(pair(rules.everywhere, coverage.everywhere));

export function entryViews(
  { rules, coverage }: AomiRules,
  kind: EntryView["kind"],
): EntryView[] {
  const [entries, covers] =
    kind === "app"
      ? [rules.apps, coverage.apps]
      : [rules.addresses, coverage.addresses];
  const entryNeed = ({ access, limits }: EntryView) =>
    [
      access.waiting.length > 0 || limits.some((one) => need(one)[0]),
      Math.max(0, ...limits.map(used)),
    ] as const;
  return entries
    .map((entry, at) => ({
      kind,
      entry,
      name:
        covers[at]!.name ||
        (kind === "address" ? shortAddress(entry.who) : entry.who),
      access: covers[at]!.access,
      limits: sortLimits(pair(entry.limits, covers[at]!.limits)),
    }))
    .sort((a, b) => byNeed(entryNeed(a), entryNeed(b)));
}

/** `Base`, `Base, Arbitrum`, `3 chains`. */
export const chainNames = (chains: readonly string[]) =>
  chains.length > 2
    ? `${chains.length} chains`
    : chains.map(tokenChainLabel).join(", ");

/** `USDC`; a token without a symbol by its short address. */
export const tokenLabel = (token: string, catalog: AomiRuleCatalog | null) =>
  catalog?.tokens.find(({ id }) => id === token)?.symbol ??
  (token.includes("/")
    ? shortAddress(token.slice(token.indexOf("/") + 1))
    : token.toUpperCase());

/** `1234.5` as `1,234.5`; the digits stay as the server sent them. */
export const grouped = (amount: string) => {
  const [whole = "", fraction] = amount.split(".");
  const spaced = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? spaced : `${spaced}.${fraction}`;
};

const ACTION_WORDS: Record<AomiRuleAction, string> = {
  spend: "Spend",
  take_out: "Take out",
  borrow: "Borrow",
  send: "Send",
};
export const actionWords = (action: AomiRuleAction) =>
  ACTION_WORDS[action] ?? action;

/** A limit being typed. */
export type LimitDraft = AomiRuleLimitDraft & { key: string };

let keys = 0;
export const newLimit = (
  action: AomiRuleAction,
  token = "usdc",
): LimitDraft => ({
  key: `new-${++keys}`,
  action,
  token,
  amount: "",
  per: "week",
});
export const editLimit = ({
  since: _since,
  ...limit
}: AomiRuleLimit): LimitDraft => ({ ...limit, key: limit.id });

const AMOUNT = /^\d+(\.\d+)?$/;
export const amountFits = (amount: string) =>
  AMOUNT.test(amount.trim()) && Number(amount) > 0;

/** The typed limits ready to send; null while one is incomplete. */
export function readyLimits(
  limits: readonly LimitDraft[],
): AomiRuleLimitDraft[] | null {
  if (!limits.every(({ amount, token }) => token && amountFits(amount)))
    return null;
  return limits.map(({ key: _key, ...limit }) => ({
    ...limit,
    amount: limit.amount.trim(),
  }));
}

/** An app or address row being typed. */
export type EntryDraft = Omit<AomiRuleEntry, "limits"> & {
  limits: LimitDraft[];
};

export const editEntry = (entry: AomiRuleEntry): EntryDraft => ({
  ...entry,
  limits: entry.limits.map(editLimit),
});

export type AddressFamily = "evm" | "solana";
/** Which chains an address can be on; null for what is no address. */
export const addressFamily = (address: string): AddressFamily | null =>
  /^0x[0-9a-fA-F]{40}$/.test(address)
    ? "evm"
    : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)
      ? "solana"
      : null;
export const chainFamily = (chain: string): AddressFamily =>
  chain.startsWith("solana:") ? "solana" : "evm";

const rowsOf = {
  app: "apps",
  address: "addresses",
} as const;

/** The rules with this row in place of the one it was, or added. */
export const putEntry =
  (kind: EntryView["kind"], entry: Entries[number], was?: string): RulesEdit =>
  (rules) => {
    const rows = rules[rowsOf[kind]];
    return {
      ...rules,
      [rowsOf[kind]]:
        was === undefined
          ? [...rows, entry]
          : rows.map((row) => (row.who === was ? entry : row)),
    };
  };
export const dropEntry =
  (kind: EntryView["kind"], who: string): RulesEdit =>
  (rules) => ({
    ...rules,
    [rowsOf[kind]]: rules[rowsOf[kind]].filter((row) => row.who !== who),
  });
export const askEveryTime =
  (kind: EntryView["kind"], who: string): RulesEdit =>
  (rules) => ({
    ...rules,
    [rowsOf[kind]]: rules[rowsOf[kind]].map((row) =>
      row.who === who ? { ...row, access: "ask" as const } : row,
    ),
  });
/** New limits go to the end; one with an id takes its old place. */
export const putEverywhere =
  (limits: readonly AomiRuleLimitDraft[]): RulesEdit =>
  (rules) => ({
    ...rules,
    everywhere: [
      ...rules.everywhere.map(
        (held) => limits.find(({ id }) => id && id === held.id) ?? held,
      ),
      ...limits.filter(({ id }) => !id),
    ],
  });
export const dropEverywhere =
  (id: string): RulesEdit =>
  (rules) => ({
    ...rules,
    everywhere: rules.everywhere.filter((limit) => limit.id !== id),
  });
