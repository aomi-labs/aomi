// An agent wallet's rules as the server keeps them: what an edit may be, what
// waits for the owner, what each limit counted, and how a trade is judged.
// Every sentence is written here, as the real server writes them, so a client
// under test can only show them.
import { sameRuleAddress } from "../../../packages/client/src/account/rules";
import { addressKey } from "../../../packages/client/src/trace/portfolio";
import type {
  AomiCommitRules,
  AomiRuleAccess,
  AomiRuleCatalog,
  AomiRuleChange,
  AomiRuleChangeLine,
  AomiRuleEntry,
  AomiRuleLimit,
  AomiRuleLimitDraft,
  AomiRules,
  AomiRulesDraft,
  AomiRulesPreview,
  AomiRulesProposal,
  AomiRulesResult,
  AomiWalletRules,
} from "../../../packages/client/src/account/rules";
import { tokenChainLabel } from "../../../packages/client/src/package-chains";
import type { FakeProtection } from "./protection";

export const BASE = "eip155:8453";
export const ARBITRUM = "eip155:42161";
export const ETHEREUM = "eip155:1";
const EVM = [ETHEREUM, BASE, ARBITRUM];
export const SOLANA = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

const app = (
  id: string,
  name: string,
  chains: string[],
  extra: Partial<AomiRuleCatalog["apps"][number]> = {},
): AomiRuleCatalog["apps"][number] => ({
  id,
  name,
  icon: null,
  chains,
  actions: ["spend"],
  markets: [],
  // Every app passed the test on these chains, but Pendle.
  protectable: id === "pendle" ? [] : chains.filter((c) => c !== ETHEREUM),
  ...extra,
});
const token = (id: string, symbol: string, name: string, chains: string[]) => ({
  id,
  symbol,
  name,
  // As the live server names it: a logo belongs to a release.
  icon: `token:${id}-r000000000000`,
  chains,
});
export const RULE_CATALOG: AomiRuleCatalog = {
  apps: [
    app("aave", "Aave", EVM, { actions: ["spend", "take_out", "borrow"] }),
    app("aerodrome", "Aerodrome", [BASE]),
    app("gmx", "GMX", [ARBITRUM]),
    app("jupiter", "Jupiter", [SOLANA]),
    app("kamino", "Kamino", [SOLANA], {
      actions: ["spend", "take_out", "borrow"],
    }),
    app("lido", "Lido", [ETHEREUM]),
    app("morpho", "Morpho", [ETHEREUM, BASE], {
      actions: ["spend", "take_out", "borrow"],
      markets: [
        { id: "steakhouse-usdc", name: "Steakhouse USDC", chains: [BASE] },
        { id: "gauntlet-weth", name: "Gauntlet WETH", chains: [ETHEREUM] },
      ],
    }),
    app("pendle", "Pendle", [ETHEREUM, ARBITRUM]),
    app("uniswap", "Uniswap", EVM),
  ],
  tokens: [
    token("usdc", "USDC", "USD Coin", [...EVM, SOLANA]),
    token("usdt", "USDT", "Tether", [...EVM, SOLANA]),
    token("eth", "ETH", "Ether", EVM),
    token("weth", "WETH", "Wrapped Ether", EVM),
    token("wbtc", "WBTC", "Wrapped Bitcoin", [ETHEREUM, ARBITRUM]),
    token("sol", "SOL", "Solana", [SOLANA]),
  ],
  chains: [
    { id: ETHEREUM, name: "Ethereum", protectable: false },
    { id: BASE, name: "Base", protectable: true },
    { id: ARBITRUM, name: "Arbitrum", protectable: true },
    { id: SOLANA, name: "Solana", protectable: true },
  ],
};

/** What a trade does: one token leaving for one app or one address. */
export type FakeTrade = {
  to: { app: string } | { address: string };
  chain: string;
  action?: "spend" | "take_out" | "borrow" | "send";
  token: string;
  amount: string;
};
type FakeAuthor = AomiRuleChange["by"];

/** What a trade comes to, in the server's words. */
const moveText = ({ action, amount, token, to }: FakeTrade, place: string) => {
  const what = `${amount} ${symbolOf(token)}`;
  if (action === "take_out") return `Take out ${what} from ${place}`;
  if (action === "borrow") return `Borrow ${what} from ${place}`;
  return "app" in to ? `${what} into ${place}` : `${what} to ${place}`;
};

export class FakeRulesError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}
const refuse = (status: number, code: string): never => {
  throw new FakeRulesError(status, code);
};

type Draft = AomiRulesDraft["rules"];
type Row = AomiRuleEntry<AomiRuleLimitDraft>;
type Kind = "app" | "address";
const ROWS = { app: "apps", address: "addresses" } as const;
const ACTIONS = {
  everywhere: ["spend"],
  app: ["spend", "take_out", "borrow"],
  address: ["send"],
};
const VERBS = {
  spend: "Spend",
  take_out: "Take out",
  borrow: "Borrow",
  send: "Send",
};
export const PERS = {
  transaction: "per transaction",
  day: "a day",
  week: "a week",
  total: "in total",
};
const NOW_USED = {
  transaction: "per transaction",
  day: "today",
  week: "this week",
  total: "in total",
};

export const symbolOf = (token: string) =>
  RULE_CATALOG.tokens.find(({ id }) => id === token)?.symbol ??
  (token.includes("/") ? token : token.toUpperCase());
export const chainName = (chain: string) =>
  RULE_CATALOG.chains.find(({ id }) => id === chain)?.name ??
  tokenChainLabel(chain);
const short = (address: string) =>
  `${address.slice(0, 6)}…${address.slice(-4)}`;
export const nameOf = (kind: Kind, { who, name }: Pick<Row, "who" | "name">) =>
  name ??
  (kind === "app"
    ? (RULE_CATALOG.apps.find(({ id }) => id === who)?.name ?? who)
    : short(who));
const plain = (amount: number) => String(Number(amount.toFixed(9)));
const accessText = (access: AomiRuleAccess) =>
  access === "run" ? "Runs without asking" : "Asks you first";
const amountText = (limit: AomiRuleLimitDraft) =>
  `${limit.amount} ${symbolOf(limit.token)} ${PERS[limit.per]}${limit.position ? ` in ${limit.position}` : ""}`;
const limitText = (limit: AomiRuleLimitDraft) =>
  `${VERBS[limit.action]} ${amountText(limit)}`;
const chainsText = (chains: string[]) =>
  chains.length === 1 ? chainName(chains[0]!) : `${chains.length} chains`;
const instantLine = (name: string, wallet: string): AomiRuleChangeLine => ({
  text: `${name} on ${wallet}: signs at once what fits the rules`,
  looser: true,
  title: name,
  place: wallet,
  from: "Asks you first",
  to: "Instant",
  mark: {},
});
const what = (limit: AomiRuleLimitDraft) =>
  [limit.action, limit.token, limit.per, limit.position].join();
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** One wallet's rules. Times are unix seconds. */
export class FakeWalletRules {
  /** Set by the wallet's `FakeProtection`: what its chains check too. */
  protection: FakeProtection | null = null;
  private revision = 0;
  private rules: AomiWalletRules = {
    everywhere: [],
    apps: [],
    addresses: [],
    other_apps: "run",
  };
  private readonly used = new Map<string, number>();
  private readonly log: { change: AomiRuleChange; next: Draft }[] = [];
  private ids = 0;

  constructor(
    private readonly wallet: { id: string; name: string },
    private readonly prefix: string,
    public standing: AomiRules["wallet"]["standing"] = "active",
  ) {}

  /** The rules as they are kept. */
  get now(): AomiWalletRules {
    return this.rules;
  }

  read(): AomiRules {
    this.expire();
    const chain = this.protection;
    const nowhere = { on_chain: [], waiting: [] };
    const { everywhere, apps, addresses, other_apps } = this.rules;
    const cover = (
      limit: AomiRuleLimit,
      held: { on_chain: string[]; waiting: string[] } = nowhere,
    ) => {
      const used = this.used.get(limit.id) ?? 0;
      return {
        id: limit.id,
        text: limitText(limit),
        ...(limit.per === "transaction"
          ? {}
          : {
              used: plain(used),
              left: plain(Math.max(0, Number(limit.amount) - used)),
            }),
        ...held,
      };
    };
    // A chain that checks this wallet lets the owner sign what it does not run.
    const access = (kind: Kind, entry: AomiRuleEntry) => {
      const { who, chains } = entry;
      const runs = entry.access === "run";
      const listed = (held: Parameters<FakeProtection["appHeld"]>[0]) =>
        kind === "app"
          ? chain!.appHeld(held, who)
          : chain!.addressHeld(held, who);
      const can = (one: string) =>
        kind === "address" || chain!.protectable(who, one);
      const { on_chain, waiting } =
        (runs && chain?.cover(chains.filter(can), listed)) || nowhere;
      const you_sign = chains.filter(
        (one) =>
          chain?.ownerOn(one) &&
          !chain.silent.includes(one) &&
          (!runs || !can(one)),
      );
      const all = chains.length > 0 && you_sign.length === chains.length;
      return {
        value: entry.access,
        text: all ? "You sign" : accessText(entry.access),
        on_chain,
        waiting,
        you_sign,
      };
    };
    const row = (kind: Kind, entry: AomiRuleEntry) => ({
      chains: entry.chains,
      access: access(kind, entry),
      limits: entry.limits.map((limit) =>
        cover(
          limit,
          kind === "address" &&
            entry.access === "run" &&
            limit.per !== "transaction"
            ? chain?.cover(entry.chains, (held) =>
                chain.addressHeld(held, entry.who, limit),
              )
            : undefined,
        ),
      ),
    });
    const tokenChains = (token: string) =>
      RULE_CATALOG.tokens.find(({ id }) => id === token)?.chains ?? [];
    const guarded = chain?.cover(chain.all, () => true).on_chain ?? [];
    return {
      wallet: { ...this.wallet, standing: this.standing },
      revision: this.revision,
      rules: this.rules,
      coverage: {
        everywhere: everywhere.map((limit) => {
          if (!chain || limit.per === "transaction") return cover(limit);
          const held = chain.cover(
            chain.all.filter((one) => tokenChains(limit.token).includes(one)),
            (held) => chain.limitHeld(held, limit),
          );
          const per_chain = chain.perChain(
            [...held.on_chain, ...held.waiting],
            limit,
          );
          return {
            ...cover(limit, held),
            ...(per_chain.length ? { per_chain } : {}),
          };
        }),
        apps: apps.map((entry) => ({
          app: entry.who,
          name: nameOf("app", entry),
          ...row("app", entry),
        })),
        addresses: addresses.map((entry) => ({
          address: entry.who,
          ...(entry.name ? { name: entry.name } : {}),
          ...row("address", entry),
        })),
        other_apps: {
          value: other_apps,
          text:
            guarded.length && guarded.length === chain?.all.length
              ? "You sign"
              : accessText(other_apps),
          ...nowhere,
          you_sign: guarded,
        },
        unread: chain?.silent ?? [],
      },
      waiting: this.waiting?.change ?? null,
      read_at: {},
    };
  }

  preview({ revision, rules }: AomiRulesDraft): AomiRulesPreview {
    if (revision !== this.revision) refuse(409, "rules_changed");
    const next = this.check(rules);
    const lines = this.lines(next);
    const looser = lines.some((line) => line.looser);
    const tighter = lines.some((line) => !line.looser);
    const notes: string[] = [];
    for (const [entry, limit] of this.placed(next)) {
      const held = limit.id ? this.held(limit.id) : undefined;
      const used = this.used.get(limit.id ?? "") ?? 0;
      if (held && held.amount !== limit.amount && used >= Number(limit.amount))
        notes.push(
          `${entry} already used ${plain(used)} ${symbolOf(limit.token)} ${NOW_USED[limit.per]}.`,
        );
    }
    return {
      direction: looser
        ? tighter
          ? "both"
          : "looser"
        : tighter
          ? "tighter"
          : "same",
      lines,
      notes,
      sign: this.protection?.sign(next) ?? [],
    };
  }

  /** The owner's edit applies; an agent's applies only when it allows no more. */
  save(
    draft: AomiRulesDraft,
    by: FakeAuthor,
    note: string | null = null,
    instant = false,
  ): AomiRulesResult {
    this.expire();
    const preview = this.preview(draft);
    const lines = instant
      ? [...preview.lines, instantLine(by.name, this.wallet.name)]
      : preview.lines;
    const direction = instant ? "looser" : preview.direction;
    if (direction === "same") refuse(409, "rules_unchanged");
    const next = this.check(draft.rules);
    const now = seconds();
    const waits = by.kind === "agent" && !/^(same|tighter)$/.test(direction);
    const change: AomiRuleChange = {
      id: `${this.prefix}${String(this.log.length + 1).padStart(12, "0")}`,
      wallet: this.wallet,
      state: waits ? "waiting" : "applied",
      by,
      note,
      base: this.revision,
      made_at: now,
      expires_at: waits ? now + 86_400 : null,
      decided_at: waits ? null : now,
      lines,
      sign: preview.sign,
    };
    if (waits && this.waiting) this.decide(this.waiting.change, "replaced");
    this.log.push({ change, next });
    if (!waits) this.apply(next);
    return {
      status: waits ? "waiting" : "applied",
      rules: this.read(),
      sign: waits ? [] : preview.sign,
    };
  }

  /** A change that is not one of the rules: protection on or off. */
  tell(title: string, place: string, to: string) {
    const now = seconds();
    const change: AomiRuleChange = {
      id: `${this.prefix}${String(this.log.length + 1).padStart(12, "0")}`,
      wallet: this.wallet,
      state: "applied",
      by: { kind: "owner", name: "You" },
      note: null,
      base: this.revision,
      made_at: now,
      expires_at: null,
      decided_at: now,
      lines: [
        {
          text: `${title}: ${to}, ${place}`,
          looser: false,
          title,
          place,
          from: null,
          to,
          mark: { protection: true },
        },
      ],
      sign: [],
    };
    this.log.push({ change, next: this.rules });
  }

  /** A connection's request: new rules, Instant for itself, or both. */
  propose(
    { rules, revision, instant_here, note }: AomiRulesProposal,
    by: FakeAuthor,
  ): AomiRulesResult {
    if (!rules && !instant_here) refuse(422, "rules_invalid");
    if (instant_here && by.kind === "owner")
      refuse(422, "rules_connection_invalid");
    return this.save(
      rules
        ? { rules, revision: revision! }
        : { rules: this.rules, revision: this.revision },
      by,
      note ?? null,
      instant_here,
    );
  }

  change(id: string): AomiRuleChange | undefined {
    this.expire();
    return this.log.find(({ change }) => change.id === id)?.change;
  }

  changes(before?: string, size = 20) {
    this.expire();
    const all = this.log.map(({ change }) => change).reverse();
    const from = before ? all.findIndex(({ id }) => id === before) + 1 : 0;
    const changes = all.slice(from, from + size);
    return {
      changes,
      next: from + size < all.length ? changes.at(-1)!.id : null,
    };
  }

  answer(id: string, answer: "approve" | "decline"): AomiRulesResult {
    this.expire();
    const entry = this.log.find(({ change }) => change.id === id)!;
    const { change, next } = entry;
    if (change.state === "expired") refuse(410, "rule_change_expired");
    if (change.state !== "waiting") refuse(409, "rule_change_not_open");
    if (answer === "decline") {
      this.decide(change, "declined");
      return { status: "unchanged", rules: this.read(), sign: [] };
    }
    if (change.base !== this.revision) refuse(409, "rules_changed");
    this.decide(change, "applied");
    const sign = this.protection?.sign(next) ?? [];
    this.apply(next);
    return { status: "applied", rules: this.read(), sign };
  }

  /** What the rules say of a trade, before it goes. */
  judge(trade: FakeTrade): AomiCommitRules {
    const { reasons, counted } = this.weigh(trade);
    const checks: AomiCommitRules["checks"] = counted.map(
      ({ limit, place, used, over }) => ({
        limit: limit.id,
        name: place === "Everywhere" ? place : `${place} limit`,
        token: limit.token,
        symbol: symbolOf(limit.token),
        amount: limit.amount,
        used: plain(used),
        asked: trade.amount,
        over,
        on_chain: false,
      }),
    );
    const kind: Kind = "app" in trade.to ? "app" : "address";
    const who = "app" in trade.to ? trade.to.app : trade.to.address;
    const entry = this.rules[ROWS[kind]].find((row) =>
      sameRuleAddress(row.who, who),
    );
    const at = chainName(trade.chain);
    // The chain has its own say: what it won't run, the owner signs.
    const chain = this.protection?.weigh(trade.chain, trade.to, trade.token);
    if (chain) {
      const symbol = symbolOf(trade.token);
      const asks = reasons.findIndex(({ kind }) =>
        /^(app_asks|app_elsewhere|address)$/.test(kind),
      );
      if (!chain.runs) {
        const [why] = asks >= 0 ? reasons.splice(asks, 1) : [];
        reasons.unshift({
          needs: "owner",
          chain: trade.chain,
          ...(why
            ? { kind: why.kind, text: why.text }
            : kind === "app" && !entry
              ? {
                  kind: "app_not_listed",
                  text: `${nameOf(kind, { who })} is not in your rules on ${at}`,
                }
              : {
                  kind: "not_on_chain",
                  text: `The chain does not allow this without you on ${at}`,
                }),
        });
      }
      if (chain.limit) {
        const { amount, used } = chain.limit;
        const over = used + Number(trade.amount) > Number(amount);
        const left = plain(Math.max(0, Number(amount) - used));
        checks.push({
          // The same limit, as this chain counts it.
          limit:
            this.rules.everywhere.find(({ token }) => token === trade.token)
              ?.id ?? "",
          name: at,
          chain: trade.chain,
          token: trade.token,
          symbol,
          amount,
          used: plain(used),
          asked: trade.amount,
          over,
          on_chain: true,
        });
        if (over)
          reasons.unshift({
            kind: "chain_limit",
            needs: "owner",
            text: `Over what the chain still allows on ${at}: ${left} ${symbol} left, this takes ${trade.amount} ${symbol}`,
            chain: trade.chain,
          });
      }
    }
    const name = nameOf(kind, entry ?? { who });
    const access: AomiCommitRules["access"] =
      kind === "app"
        ? [
            {
              app: who,
              name: `${name} access`,
              allowed: !reasons.some(({ kind }) =>
                /^(app_|not_on_chain)/.test(kind),
              ),
              // A chain holds taking out and borrowing by their functions.
              on_chain:
                Boolean(chain) &&
                !/^(take_out|borrow)$/.test(trade.action ?? ""),
            },
          ]
        : [];
    const TITLES: Record<string, string> = {
      app_asks: `${name} asks you first`,
      app_elsewhere: `${name} is not allowed there`,
      app_not_listed: `${name} is not in your rules`,
      address: `${name} asks you first`,
      not_on_chain: "The chain needs your signature",
      chain_limit: "Over what the chain still allows",
    };
    const signs = reasons.some(({ needs }) => needs === "owner");
    const paused = this.standing !== "active";
    if (paused)
      reasons.unshift({
        kind: "paused",
        needs: "owner",
        text: `${this.wallet.name} is ${this.standing}`,
        chain: null,
      });
    const over = counted.find((one) => one.over);
    // Raising is only offered when that alone lets a trade like this go.
    if (over && reasons.length === 1)
      reasons[0]!.raise = {
        limit: over.limit.id,
        amount: plain(over.used + Number(trade.amount)),
      };
    return {
      verdict: paused
        ? "refuse"
        : signs
          ? "owner"
          : reasons.length
            ? "ask"
            : "go",
      revision: this.revision,
      title: paused
        ? "Wallet paused"
        : signs && reasons[0]!.kind !== "limit"
          ? TITLES[reasons[0]!.kind]!
          : over
            ? `${plain(over.used + Number(trade.amount) - Number(over.limit.amount))} ${symbolOf(over.limit.token)} over ${over.place === "Everywhere" ? "your" : over.place} limit`
            : reasons.length
              ? TITLES[reasons[0]!.kind]!
              : "Within your rules",
      coverage: "full",
      reasons,
      access,
      checks,
      moves: [
        {
          deed: trade.action ?? (kind === "app" ? "spend" : "send"),
          chain: trade.chain,
          token: trade.token,
          symbol: symbolOf(trade.token),
          amount: trade.amount,
          ...(kind === "app" ? { app: who } : { address: who }),
          ...((kind === "app" || entry) && { name }),
          text: moveText(trade, name),
        },
      ],
    };
  }

  /** The trade went: every limit it counts toward has it. */
  count(trade: FakeTrade) {
    if (trade.action !== "borrow" && trade.action !== "take_out")
      this.protection?.count(trade.chain, trade.token, Number(trade.amount));
    for (const { limit, used } of this.weigh(trade).counted)
      if (limit.per !== "transaction")
        this.used.set(limit.id, used + Number(trade.amount));
  }

  private weigh(trade: FakeTrade) {
    const kind: Kind = "app" in trade.to ? "app" : "address";
    const who = "app" in trade.to ? trade.to.app : trade.to.address;
    const action = trade.action ?? (kind === "app" ? "spend" : "send");
    const row = this.rules[ROWS[kind]].find((entry) =>
      sameRuleAddress(entry.who, who),
    );
    const name = nameOf(kind, row ?? { who });
    const reasons: AomiCommitRules["reasons"] = [];
    const here = row?.chains.includes(trade.chain);
    if (kind === "address" && !here)
      reasons.push({
        kind: "address",
        needs: "tap",
        text: `${name} may not get money without asking on ${chainName(trade.chain)}`,
        chain: trade.chain,
      });
    else if (
      row ? !here || row.access === "ask" : this.rules.other_apps === "ask"
    )
      reasons.push({
        kind: row && !here ? "app_elsewhere" : "app_asks",
        needs: "tap",
        text:
          row && !here
            ? `Your rules do not allow ${name} on ${chainName(trade.chain)}`
            : `${name} asks you first on ${chainName(trade.chain)}`,
        chain: trade.chain,
      });
    const places: [string, AomiRuleLimit[]][] = [
      [
        "Everywhere",
        /^(spend|send)$/.test(action) ? this.rules.everywhere : [],
      ],
      [name, (row?.limits ?? []).filter((one) => one.action === action)],
    ];
    const counted = places.flatMap(([place, limits]) =>
      limits
        .filter((limit) => limit.token === trade.token)
        .map((limit) => {
          const used = this.used.get(limit.id) ?? 0;
          const left = Number(limit.amount) - used;
          const over = Number(trade.amount) > left;
          if (over)
            reasons.push({
              kind: "limit",
              needs: "tap",
              text: `Over the limit "${limitText(limit)}" (${place}): ${plain(Math.max(0, left))} ${symbolOf(limit.token)} left, this takes ${trade.amount} ${symbolOf(limit.token)}`,
              chain: null,
              limit: limit.id,
            });
          return { limit, place, used, over };
        }),
    );
    return { reasons, counted };
  }

  private get waiting() {
    return this.log.find(({ change }) => change.state === "waiting");
  }
  private decide(change: AomiRuleChange, state: AomiRuleChange["state"]) {
    change.state = state;
    change.decided_at = seconds();
  }
  private expire() {
    const open = this.waiting?.change;
    if (open && open.expires_at! <= seconds()) this.decide(open, "expired");
  }

  private held(id: string): AomiRuleLimit | undefined {
    const { everywhere, apps, addresses } = this.rules;
    return [
      ...everywhere,
      ...[...apps, ...addresses].flatMap(({ limits }) => limits),
    ].find((limit) => limit.id === id);
  }

  private apply(next: Draft) {
    const since = seconds();
    const settle = (limits: AomiRuleLimitDraft[]) =>
      limits.map((limit): AomiRuleLimit => {
        const held = limit.id ? this.held(limit.id) : undefined;
        // One that counts something else starts to count again.
        const kept = held && what(held) === what(limit);
        const id = kept ? held.id : `limit-${++this.ids}`;
        return { ...limit, id, since: kept ? held.since : since };
      });
    const rows = (entries: Row[]) =>
      entries.map((entry) => ({ ...entry, limits: settle(entry.limits) }));
    this.rules = {
      everywhere: settle(next.everywhere),
      apps: rows(next.apps),
      addresses: rows(next.addresses),
      other_apps: next.other_apps,
    };
    this.revision += 1;
  }

  /** What the server refuses to keep. */
  private check(rules: Draft): Draft {
    const limits = (
      held: AomiRuleLimitDraft[],
      place: keyof typeof ACTIONS,
    ) => {
      if (new Set(held.map(what)).size !== held.length)
        refuse(422, "rules_twice");
      for (const limit of held) {
        if (!ACTIONS[place].includes(limit.action))
          refuse(422, "rules_action_place_mismatch");
        if (!limit.token) refuse(422, "rules_token_missing");
        if (!/^\d+(\.\d+)?$/.test(limit.amount) || !(Number(limit.amount) > 0))
          refuse(422, "rules_amount_invalid");
        if (limit.position && place !== "app")
          refuse(422, "rules_position_place_mismatch");
      }
    };
    limits(rules.everywhere, "everywhere");
    for (const kind of ["app", "address"] as const) {
      const rows = rules[ROWS[kind]];
      if (new Set(rows.map(({ who }) => addressKey(who))).size !== rows.length)
        refuse(422, "rules_twice");
      for (const { who, name, chains, limits: held } of rows) {
        if (!chains.length) refuse(422, "rules_chain_invalid");
        if (name && Buffer.byteLength(name) > 60)
          refuse(422, "rules_name_too_long");
        if (kind === "address") {
          const evm = /^0x[0-9a-fA-F]{40}$/.test(who);
          if (!evm && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(who))
            refuse(422, "rules_address_invalid");
          if (chains.some((chain) => chain.startsWith("eip155:") !== evm))
            refuse(422, "rules_address_chain_mismatch");
        }
        limits(held, kind);
      }
    }
    return rules;
  }

  private *placed(rules: Draft): Generator<[string, AomiRuleLimitDraft]> {
    for (const limit of rules.everywhere) yield ["Everywhere", limit];
    for (const kind of ["app", "address"] as const)
      for (const entry of rules[ROWS[kind]])
        for (const limit of entry.limits) yield [nameOf(kind, entry), limit];
  }

  /** What an edit does, one line for each thing. */
  private lines(next: Draft): AomiRuleChangeLine[] {
    const lines: AomiRuleChangeLine[] = [];
    type At = Pick<AomiRuleChangeLine, "title" | "place" | "mark">;
    const say = (
      at: At,
      from: string | null,
      to: string,
      looser: boolean,
      worded = from === null ? to : `${from} to ${to}`,
    ) =>
      lines.push({
        text: `${at.title}${at.place === "Everywhere" ? " everywhere" : ` on ${at.place}`}: ${worded}`,
        looser,
        ...at,
        from,
        to,
      });
    const limits = (
      at: (limit: AomiRuleLimitDraft) => At,
      was: AomiRuleLimit[],
      now: AomiRuleLimitDraft[],
    ) => {
      for (const limit of now) {
        const held = was.find(({ id }) => id === limit.id);
        if (held && limitText(held) === limitText(limit)) continue;
        // Only the amount moved: the rest is said once.
        const short = held && what(held) === what(limit);
        say(
          at(limit),
          held ? (short ? held.amount : amountText(held)) : null,
          amountText(limit),
          Boolean(
            held && (!short || Number(limit.amount) > Number(held.amount)),
          ),
        );
      }
      for (const held of was)
        if (!now.some(({ id }) => id === held.id))
          say(at(held), amountText(held), "Removed", true);
    };
    limits(
      ({ token }) => ({
        title: `${symbolOf(token)} limit`,
        place: "Everywhere",
        mark: { token },
      }),
      this.rules.everywhere,
      next.everywhere,
    );
    for (const kind of ["app", "address"] as const) {
      const was = this.rules[ROWS[kind]];
      const now = next[ROWS[kind]];
      const at = (row: Row): At => ({
        title: nameOf(kind, row),
        place: chainsText(row.chains),
        mark: { [kind]: row.who },
      });
      const limitAt = (row: Row) => (limit: AomiRuleLimitDraft) => ({
        ...at(row),
        title: `${nameOf(kind, row)}${/^(take_out|borrow)$/.test(limit.action) ? ` ${VERBS[limit.action].toLowerCase()}` : ""} limit`,
      });
      for (const row of now) {
        const held = was.find(({ who }) => who === row.who);
        if (!held) {
          say(
            at(row),
            null,
            "Added",
            kind === "address" || row.access === "run",
          );
          limits(limitAt(row), [], row.limits);
          continue;
        }
        if (held.access !== row.access)
          say(
            at(row),
            accessText(held.access),
            accessText(row.access),
            row.access === "run",
          );
        if (!same([...held.chains].sort(), [...row.chains].sort()))
          say(
            at(row),
            chainsText(held.chains),
            chainsText(row.chains),
            row.chains.some((chain) => !held.chains.includes(chain)),
          );
        if (held.name !== row.name)
          say(at(row), nameOf(kind, held), nameOf(kind, row), true);
        limits(limitAt(row), held.limits, row.limits);
      }
      for (const held of was)
        if (!now.some(({ who }) => who === held.who))
          say(
            at(held),
            null,
            "Removed",
            kind === "app" && this.rules.other_apps === "run",
          );
    }
    if (this.rules.other_apps !== next.other_apps)
      say(
        { title: "Other supported apps", place: "Everywhere", mark: {} },
        accessText(this.rules.other_apps),
        accessText(next.other_apps),
        next.other_apps === "run",
      );
    return lines;
  }
}

const seconds = () => Math.floor(Date.now() / 1000);
