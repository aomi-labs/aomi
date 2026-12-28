import {
  tokenChainLabel,
  perWords,
  shortAddress,
  type AomiRule,
  type AomiRuleAction,
  type AomiRuleCatalog,
  type AomiRuleChange,
  type AomiRulePer,
  type AomiRulePlace,
  type AomiRuleView,
  type PortfolioWallet,
} from "@aomi-labs/client";

/** A limit at least this used is near it. */
export const NEAR = 0.8;

/** What the wallet's agent may do where no rule says otherwise. */
export type RuleDefaults = {
  /** Apps go ahead without asking. */
  apps: boolean;
  /** So do sends to any address. */
  sends: boolean;
};

const bare = (rule: AomiRule) => !rule.token && !rule.limit;
/** The two rules without a limit that stand for a wallet's defaults. */
const DEFAULT_RULES: Record<keyof RuleDefaults, (rule: AomiRule) => boolean> = {
  apps: (rule) => bare(rule) && !rule.action && rule.place.kind === "any_app",
  sends: (rule) => bare(rule) && rule.place.kind === "any_address",
};

const inForce = (view: AomiRuleView, now: number) =>
  view.rule.until === undefined || view.rule.until > now;

/** The rules someone set: in force, and not a default. */
export const ownRules = (
  views: readonly AomiRuleView[],
  now = Date.now() / 1000,
): AomiRuleView[] =>
  views.filter(
    (view) =>
      inForce(view, now) &&
      !Object.values(DEFAULT_RULES).some((is) => is(view.rule)),
  );

export function ruleDefaults(
  views: readonly AomiRuleView[],
  now = Date.now() / 1000,
): RuleDefaults {
  const live = views.filter((view) => inForce(view, now));
  return {
    apps: live.some(({ rule }) => DEFAULT_RULES.apps(rule)),
    sends: live.some(({ rule }) => DEFAULT_RULES.sends(rule)),
  };
}

/** `rules` with one default set to go ahead (`on`) or to ask. */
export function withDefault(
  rules: readonly AomiRule[],
  key: keyof RuleDefaults,
  on: boolean,
): AomiRule[] {
  const rest = rules.filter((rule) => !DEFAULT_RULES[key](rule));
  if (!on) return rest;
  return [
    ...rest,
    key === "apps"
      ? { place: { kind: "any_app" } }
      : { action: "send", place: { kind: "any_address" } },
  ];
}

/** `apps go ahead, sends ask`, or `always ask`. */
export const defaultsLabel = ({ apps, sends }: RuleDefaults) =>
  apps === sends
    ? `always ${apps ? "go ahead" : "ask"}`
    : `apps ${apps ? "go ahead" : "ask"}, sends ${sends ? "go ahead" : "ask"}`;

/** What a rule lets the agent do; `any` is everything an app does. */
export type DraftAction = AomiRuleAction | "any";

const ACTION_WORDS: Record<DraftAction, string> = {
  any: "Anything",
  spend: "Spend",
  take_out: "Take out",
  borrow: "Borrow",
  send: "Send",
};
export const actionWords = (action: DraftAction) => ACTION_WORDS[action];

/** What a rule is about; only sends reach an address. */
export const ruleAction = ({ action, place }: AomiRule): DraftAction =>
  action ??
  (place.kind === "address" || place.kind === "any_address" ? "send" : "any");

/** `Uniswap`, `steakUSDC`, `0x9a1b…0c07`, `Any app`. */
export function placeLabel(
  place: AomiRulePlace,
  catalog: AomiRuleCatalog | null,
): string {
  switch (place.kind) {
    case "any_app":
      return "Any app";
    case "any_address":
      return "Any address";
    case "address":
      return shortAddress(place.address);
    case "position":
      return place.label;
    case "app":
      return (
        catalog?.apps.find((app) => app.id === place.id)?.label ??
        place.id.charAt(0).toUpperCase() + place.id.slice(1)
      );
  }
}

/**
 * What the agent may do at a place: an address only takes sends, and only a
 * rule without a limit covers everything.
 */
export function actionsAt(
  { place, per }: Pick<RuleDraft, "place" | "per">,
  catalog: AomiRuleCatalog | null,
): DraftAction[] {
  if (place.kind === "address" || place.kind === "any_address") return ["send"];
  if (place.kind === "position") return ["spend", "take_out"];
  const actions: readonly AomiRuleAction[] =
    place.kind === "any_app"
      ? ["take_out", "borrow"]
      : (catalog?.apps.find((one) => one.id === place.id)?.actions ?? []);
  return [
    ...(per ? [] : (["any"] as const)),
    "spend",
    ...actions.filter((one) => one !== "spend"),
  ];
}

/** What a rule's token is called: `USDC`, `0x1f98…4201`, `Any token`. */
export const tokenLabel = ({
  token,
  symbol,
}: Pick<AomiRule, "token" | "symbol">) =>
  symbol ??
  (token ? shortAddress(token.slice(token.indexOf("/") + 1)) : "Any token");

/** The rule as a row reads: `Aave · 5 USDC a day`. */
export function ruleTitle(
  rule: AomiRule,
  catalog: AomiRuleCatalog | null,
): string {
  const { name, place, action, limit } = rule;
  const verb =
    action === "take_out" || action === "borrow"
      ? `${ACTION_WORDS[action].toLowerCase()} `
      : "";
  return `${name ?? placeLabel(place, catalog)} · ${verb}${
    limit
      ? `${limit.amount} ${tokenLabel(rule)} ${perWords(limit.per)}`
      : `${tokenLabel(rule)}, no limit`
  }`;
}

/** One rule a change touches, or one wallet setting (`rule: null`). */
export type ChangeRowView = {
  rule: AomiRule | null;
  title: string;
  line: string;
  value: string;
  loosens: boolean;
};

const ACTION_NOUNS: Partial<Record<AomiRuleAction, string>> = {
  take_out: "taking out",
  borrow: "borrowing",
};

const chainsLabel = (chains: readonly string[] = []) =>
  chains.length > 1
    ? `${chains.length} chains`
    : chains[0]
      ? tokenChainLabel(chains[0])
      : "all chains";

const endDate = (until?: number) =>
  until
    ? `ends ${new Date(until * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`
    : "no end date";

/** A change's lines as rows, one per rule: a rule can have several lines. */
export function changeRows(
  { lines }: Pick<AomiRuleChange, "lines">,
  catalog: AomiRuleCatalog | null,
): ChangeRowView[] {
  const rows = new Map<string, ChangeRowView>();
  for (const { text, loosens, before, after } of lines) {
    const rule = after ?? before;
    if (!rule) {
      rows.set(text, { rule: null, title: text, line: "", value: "", loosens });
      continue;
    }
    const key = rule.id ?? text;
    const held = rows.get(key);
    if (held) {
      held.loosens ||= loosens;
      continue;
    }
    const raised = before?.limit?.amount !== after?.limit?.amount;
    rows.set(key, {
      rule,
      title: tokenLabel(rule),
      line: [
        placeLabel(rule.place, catalog),
        rule.action && ACTION_NOUNS[rule.action],
        rule.limit ? perWords(rule.limit.per) : "no limit",
        chainsLabel(rule.chains),
        // Beside a new amount, the new end date still has to show.
        before && after && raised && before.until !== after.until
          ? endDate(after.until)
          : undefined,
      ]
        .filter(Boolean)
        .join(" · "),
      value: !after
        ? "Removed"
        : !before
          ? `New${after.limit ? ` · ${after.limit.amount}` : ""}`
          : raised
            ? `${before.limit?.amount} → ${after.limit?.amount}`
            : before.until !== after.until
              ? endDate(after.until)
              : "Renamed",
      loosens,
    });
  }
  return [...rows.values()];
}

/** A change in a few words: `Raise Uniswap limit`, `3 rule changes`. */
export function changeTitle(
  change: Pick<AomiRuleChange, "lines">,
  catalog: AomiRuleCatalog | null,
): string {
  const rows = changeRows(change, catalog);
  const [row] = rows;
  if (rows.length !== 1 || !row) return `${rows.length} rule changes`;
  if (!row.rule) return row.title;
  const { before, after } = change.lines[0]!;
  const place = placeLabel(row.rule.place, catalog).replace(/^Any/, "any");
  if (!after) return `Remove ${place} rule`;
  if (!before) return `Add ${place} rule`;
  // No limit on either side: only its name or end changed.
  const [from, to] = [before, after].map((rule) =>
    Number(rule.limit?.amount ?? 0),
  );
  return from === to
    ? `Change ${place} rule`
    : `${to! > from! ? "Raise" : "Lower"} ${place} limit`;
}

/** A rule as its form holds it; `per: null` is no limit. */
export type RuleDraft = {
  /** The rule's id when editing it. */
  id?: string;
  place: AomiRulePlace;
  chains: string[];
  action: DraftAction;
  /** A catalog id or `<caip2>/<address>`; undefined is any token. */
  token?: string;
  /** What the token is called, for the sentence. */
  symbol?: string;
  amount: string;
  per: AomiRulePer | null;
  name: string;
  until?: number;
};

const draft = (preset: Partial<RuleDraft>): RuleDraft => ({
  place: { kind: "any_app" },
  chains: [],
  action: "spend",
  amount: "",
  per: "day",
  name: "",
  ...preset,
});

export const emptyDraft = () => draft({});

const usdc = (amount: string) => ({ token: "usdc", symbol: "USDC", amount });
/** The rules the empty page offers to start from. */
export const RULE_STARTS: { name: string; hint: string; draft: RuleDraft }[] = [
  {
    name: "Cap an app",
    hint: "At most 50 USDC a day on Aave.",
    draft: draft({ place: { kind: "app", id: "aave" }, ...usdc("50") }),
  },
  {
    name: "Cap every transaction",
    hint: "At most 100 USDC each, in any app.",
    draft: draft({ per: "transaction", ...usdc("100") }),
  },
  {
    name: "Trust an address",
    hint: "Send up to 100 USDC a day there without asking.",
    draft: draft({
      place: { kind: "address", address: "" },
      action: "send",
      ...usdc("100"),
    }),
  },
];

export function draftOf(rule: AomiRule): RuleDraft {
  return {
    id: rule.id,
    place: rule.place,
    chains: rule.chains ?? [],
    action: ruleAction(rule),
    token: rule.token,
    symbol: rule.symbol,
    amount: rule.limit?.amount ?? "",
    per: rule.limit?.per ?? null,
    name: rule.name ?? "",
    until: rule.until,
  };
}

const AMOUNT = /^\d+(\.\d+)?$/;

/** The draft as a rule to save; null while it is incomplete. */
export function draftRule(draft: RuleDraft): AomiRule | null {
  const amount = draft.amount.trim();
  if (draft.per && (!draft.token || !AMOUNT.test(amount) || !Number(amount)))
    return null;
  if (draft.place.kind === "address" && !draft.place.address.trim())
    return null;
  const rule: AomiRule = {
    ...(draft.action === "any" ? {} : { action: draft.action }),
    place:
      draft.place.kind === "address"
        ? { kind: "address", address: draft.place.address.trim() }
        : draft.place,
    ...(draft.id ? { id: draft.id } : {}),
    ...(draft.token ? { token: draft.token } : {}),
    ...(draft.per ? { limit: { amount, per: draft.per } } : {}),
    ...(draft.chains.length ? { chains: draft.chains } : {}),
    ...(draft.name.trim() ? { name: draft.name.trim() } : {}),
    ...(draft.until ? { until: draft.until } : {}),
  };
  return rule;
}

/** The draft as one sentence: `Take out up to 500 USDC a day from Aave on Base.` */
export function draftSentence(
  draft: RuleDraft,
  catalog: AomiRuleCatalog | null,
): string {
  const token =
    draft.symbol ?? (draft.token ? draft.token.toUpperCase() : "any token");
  const what = draft.per
    ? `up to ${draft.amount || "…"} ${token} ${perWords(draft.per)}`
    : `${token} without a limit`;
  const chains = draft.chains.length
    ? ` on ${draft.chains.map(tokenChainLabel).join(", ")}`
    : "";
  const taken = draft.action === "take_out" || draft.action === "borrow";
  const at = draft.action === "send" ? "to" : taken ? "from" : "in";
  const back = taken ? ", back to this wallet" : "";
  const reset =
    draft.per === "day" || draft.per === "week" ? " Resets at 00:00 UTC." : "";
  const verb = draft.action === "any" ? "Use" : actionWords(draft.action);
  return `${verb} ${what} ${at} ${placeLabel(draft.place, catalog)}${chains}${back}.${reset}`;
}

/** A Portfolio position a Take out rule can name. */
export type RulePosition = {
  place: Extract<AomiRulePlace, { kind: "position" }>;
  chain: string;
  token: string;
  symbol: string;
};

/** The wallet's positions as rule places, with the token each holds. */
export function walletPositions(
  wallets: readonly PortfolioWallet[],
): RulePosition[] {
  return wallets.flatMap((wallet) =>
    wallet.packages.flatMap((pkg) =>
      pkg.positions.flatMap((position) => {
        const leg = position.legs.find((one) => one.sign > 0 && one.symbol);
        const cut = position.key.lastIndexOf("/");
        if (!leg || cut < 0) return [];
        return [
          {
            place: {
              kind: "position" as const,
              app: position.package.replace(/^aomi\//, ""),
              id: position.key.slice(0, cut),
              label: position.name ?? leg.symbol!,
            },
            chain: position.chain,
            token: `${position.chain}/${leg.asset}`,
            symbol: leg.symbol!,
          },
        ];
      }),
    ),
  );
}
