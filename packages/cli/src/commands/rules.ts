import {
  AomiApiError,
  limitPlace,
  RULE_ACTIONS,
  RULE_ERROR_CODES,
  RULE_PERS,
  rulesDraft,
  sameRuleAddress,
  tokenChainLabel,
  type Aomi,
  type AomiAgentWallet,
  type AomiProtection,
  type AomiRuleAction,
  type AomiRuleCatalog,
  type AomiRuleChange,
  type AomiRuleEntry,
  type AomiRuleLimitCover,
  type AomiRuleLimitDraft,
  type AomiRulePer,
  type AomiRules,
  type AomiRulesDraft,
  type AomiRulesResult,
} from "@aomi-labs/client";
import {
  CliError,
  baseUrlOf,
  connect,
  json,
  out,
  table,
  usage,
  type ConnectFlags,
} from "../context";
import { plain } from "../trace";

export type Flags = ConnectFlags & { json?: boolean; wallet?: string };
export type SetFlags = Flags & {
  action?: string;
  market?: string;
  on?: string[];
  name?: string;
  ask?: boolean;
};
type Draft = AomiRulesDraft["rules"];
type Row = AomiRuleEntry<AomiRuleLimitDraft>;

function timeLeft(expiresAt: number): string {
  const seconds = expiresAt - Math.floor(Date.now() / 1000);
  if (seconds <= 0) return "expired";
  return seconds >= 3600
    ? `${Math.floor(seconds / 3600)} h left`
    : `${Math.max(1, Math.floor(seconds / 60))} min left`;
}

const changeLines = (change: Pick<AomiRuleChange, "lines">) =>
  change.lines.map(({ text, looser }) =>
    plain(`${looser ? "↑" : "-"} ${text}`),
  );

const chainsOf = (chains: readonly string[]) =>
  chains.map(tokenChainLabel).join(", ");

/** The wallet's protection as the CLI shows it. `null`: there is none to show. */
type Shown = AomiProtection | "unread" | null;

const chainsIn = (
  protection: Shown,
  has: (state: AomiProtection["chains"][number]["state"]) => boolean,
) =>
  protection && protection !== "unread"
    ? protection.chains.filter(
        ({ state, offered, parts }) =>
          has(state) &&
          // Silence where it isn't offered and was never asked for means nothing.
          (state !== "unread" || offered || parts.length > 0),
      )
    : [];
/** Only a chain that was read counts as protected. */
const protectedOn = (protection: Shown) =>
  chainsIn(protection, (state) => state === "on").map(({ chain }) => chain);

/** What is true of the protection, one line each; nothing while it is off. */
export function protectionLines(protection: Shown, url: string): string[] {
  if (!protection) return [];
  if (protection === "unread")
    return [`This sign-in can't read on-chain protection: ${url}`];
  const steps = protection.open?.steps ?? [];
  const chains = (...states: string[]) => [
    ...new Set(
      steps
        .filter(({ state }) => states.includes(state))
        .map(({ chain }) => chain),
    ),
  ];
  const unsigned = chains("todo", "asked", "rejected");
  const sent = chains("signed", "sent");
  return [
    ...chainsIn(protection, (state) => state === "unread").map(
      ({ text }) => text,
    ),
    ...(unsigned.length ? [`Sign for ${chainsOf(unsigned)}: ${url}`] : []),
    ...(!unsigned.length && sent.length
      ? [`Waiting for ${chainsOf(sent)}`]
      : []),
  ];
}

/** Who checks a line, once protection is on somewhere. */
const checkedBy = (
  { on_chain, waiting }: { on_chain: string[]; waiting: string[] },
  /** Where a chain would check it and can't be read. */
  unread: string[],
  all = "on chain",
) => {
  if (waiting.length) return `sign for ${chainsOf(waiting)}`;
  if (unread.length) return `can't check ${chainsOf(unread)}`;
  return on_chain.length ? all : "Aomi only";
};

/** What is used, by the count that stops a trade first: Aomi's, or a chain's
 * where less is left. */
function usedOf({ used, left, per_chain = [] }: AomiRuleLimitCover): string {
  if (used === undefined) return "";
  const low = per_chain.reduce(
    (low, one) => (Number(one.left) < Number(low.left) ? one : low),
    { used, left: left ?? used, chain: "" },
  );
  return `${low.used} used${low.chain ? ` on ${tokenChainLabel(low.chain)}` : ""}`;
}

/** Every place with what runs there, its limits and what they used. */
export function rulesLines(
  rules: AomiRules,
  protection: Shown = null,
  url = "",
): string[] {
  const { everywhere, apps, addresses, other_apps } = rules.coverage;
  const on = protectedOn(protection);
  const silent = chainsIn(protection, (state) => state === "unread").map(
    ({ chain }) => chain,
  );
  /** Which of a row's chains say nothing now, or did when they were read. */
  const unread = (chains: string[], on_chain: string[]) => [
    ...new Set([
      ...rules.coverage.unread.filter((chain) => chains.includes(chain)),
      ...on_chain.filter((chain) => silent.includes(chain)),
    ]),
  ];
  const shown =
    chainsIn(protection, (state) => state !== "off" && state !== "unread")
      .length > 0;
  const rows: string[][] = [];
  const add = (
    place: string,
    access: string | undefined,
    limits: readonly AomiRuleLimitCover[],
    by?: Parameters<typeof checkedBy>[0] & { chains: string[] },
    each?: string,
    /** Where a chain counts its limits too. */
    counted: string[] = [],
  ) => {
    const lines = [
      ...(access
        ? [
            [
              access,
              "",
              by ? checkedBy(by, unread(by.chains, by.on_chain)) : "",
            ],
          ]
        : []),
      ...limits.map((limit) => [
        limit.text,
        usedOf(limit),
        checkedBy(limit, unread(counted, limit.on_chain), each),
      ]),
    ];
    lines.forEach((line, at) =>
      rows.push([at ? "" : place, ...line.slice(0, shown ? 3 : 2)]),
    );
  };
  add(
    "Everywhere",
    everywhere.length ? undefined : "No limit",
    everywhere,
    undefined,
    on.length > 1 ? "on chain, each chain" : undefined,
    rules.coverage.unread,
  );
  for (const { name, access, chains, limits } of apps)
    add(name, `${access.text} · ${chainsOf(chains)}`, limits, {
      ...access,
      chains,
    });
  const everywhereOn =
    protection !== "unread" &&
    Boolean(protection?.chains.every(({ state }) => state === "on"));
  add(
    "Other apps",
    other_apps.you_sign.length && !everywhereOn
      ? `${other_apps.text}, you sign on ${chainsOf(other_apps.you_sign)}`
      : other_apps.text,
    [],
  );
  for (const { address, name, access, chains, limits } of addresses)
    add(
      name ?? address,
      `${access.text} · ${chainsOf(chains)}`,
      limits,
      { ...access, chains },
      undefined,
      chains,
    );
  add(
    "New addresses",
    on.length ? `You sign on ${chainsOf(on)}` : "Asks you first",
    [],
  );
  const { waiting, wallet } = rules;
  return [
    [
      wallet.name,
      ...(wallet.standing === "active" ? [] : [wallet.standing]),
      ...(on.length ? [`protected on ${chainsOf(on)}`] : []),
    ].join(" · "),
    ...protectionLines(protection, url).map((line) => `  ${line}`),
    ...table(rows).map((row) => `  ${row}`),
    ...(waiting?.expires_at
      ? [
          `  Waiting for you · ${waiting.id} · ${timeLeft(waiting.expires_at)}`,
          ...changeLines(waiting).map((line) => `    ${line}`),
        ]
      : []),
  ].map(plain);
}

const changeUrl = (flags: ConnectFlags, id: string) =>
  `${baseUrlOf(flags)}/rules/${encodeURIComponent(id)}`;

const active = async (aomi: Aomi): Promise<AomiAgentWallet[]> =>
  (await aomi.account.wallets.agentWallets()).wallets.filter(
    (wallet) => wallet.archived_at === null,
  );

/** `--wallet` by id or name, else the account's one agent wallet. */
export async function walletOf(aomi: Aomi, flags: Flags): Promise<string> {
  const { wallet: asked } = flags;
  const wallets = await active(aomi);
  if (asked) {
    const named = wallets.filter(({ name }) => same(name, asked));
    return named.length === 1 ? named[0]!.id : asked;
  }
  if (wallets.length === 1) return wallets[0]!.id;
  throw usage(
    wallets.length
      ? `Pass --wallet <id>: ${wallets.map((wallet) => `${wallet.id} (${wallet.name})`).join(", ")}`
      : "No agent wallets yet",
  );
}

/** `aomi rules`: each agent wallet with its rules. */
export async function list(flags: Flags): Promise<void> {
  const aomi = await connect(flags);
  const ids = flags.wallet
    ? [await walletOf(aomi, flags)]
    : (await active(aomi)).map((wallet) => wallet.id);
  if (!ids.length) return out(flags.json ? "" : "No agent wallets yet");
  for (const [index, id] of ids.entries()) {
    const rules = await aomi.account.rules.get(id);
    if (flags.json) {
      json(rules);
      continue;
    }
    if (index) out();
    rulesLines(rules, await protectionOf(aomi, id), rulesUrl(flags)).forEach(
      (line) => out(line),
    );
  }
}

/** Where the owner signs. The CLI never does. */
const rulesUrl = (flags: ConnectFlags) => `${baseUrlOf(flags)}/rules`;

/** The chains that keep the old rules until the owner signed; waiting exits 3. */
function toSign({ sign }: Pick<AomiRulesResult, "sign">, flags: ConnectFlags) {
  const chains = [...new Set(sign.map(({ chain }) => chain))];
  if (!chains.length) return undefined;
  process.exitCode = 3;
  return `Sign for ${chainsOf(chains)}: ${rulesUrl(flags)}`;
}

/** An older server has no protection; a sign-in that can't read it is told so. */
async function protectionOf(aomi: Aomi, id: string): Promise<Shown> {
  try {
    return await aomi.account.protection.get(id);
  } catch (error) {
    if (error instanceof AomiApiError && error.status === 404) return null;
    if (notOwner(error)) return "unread";
    throw error;
  }
}

/** `aomi rules protection`: which chains check the rules, and where to sign. */
export async function protection(flags: Flags): Promise<void> {
  const aomi = await connect(flags);
  const held = await protectionOf(aomi, await walletOf(aomi, flags));
  if (flags.json) return json(held);
  const on = protectedOn(held);
  const lines = protectionLines(held, rulesUrl(flags));
  if (on.length) out(`Protected on ${chainsOf(on)}`);
  else if (!lines.length)
    out(held ? "On-chain protection is off" : "No on-chain protection here");
  lines.forEach((line) => out(plain(line)));
  if (held && held !== "unread") out(`Change it at ${rulesUrl(flags)}`);
}

/** `aomi rules changes`: what changed, and who did it. */
export async function changes(flags: Flags): Promise<void> {
  const aomi = await connect(flags);
  const page = await aomi.account.rules.changes(await walletOf(aomi, flags));
  if (flags.json) return json(page);
  if (!page.changes.length) return out("No changes yet");
  table([
    ["WHEN", "BY", "STATE", "WHAT"],
    ...page.changes.flatMap((change) =>
      changeLines(change).map((line, at) =>
        at
          ? ["", "", "", line]
          : [
              new Date(change.made_at * 1000)
                .toISOString()
                .slice(0, 16)
                .replace("T", " "),
              plain(change.by.name),
              change.state,
              line,
            ],
      ),
    ),
  ]).forEach((row) => out(row));
}

/** The change, when it still waits for the owner and is `--wallet`'s. */
async function open(
  aomi: Aomi,
  id: string,
  flags: Flags,
): Promise<AomiRuleChange> {
  let change: AomiRuleChange;
  try {
    change = await aomi.account.rules.getChange(id);
  } catch (error) {
    if (
      error instanceof AomiApiError &&
      error.code === RULE_ERROR_CODES.changeNotFound
    )
      throw new CliError(`No rule change ${id} on this account`);
    throw error;
  }
  if (change.state !== "waiting")
    throw new CliError(`This change isn't waiting for you (${change.state})`);
  const wallet = flags.wallet && (await walletOf(aomi, flags));
  if (wallet && wallet !== change.wallet.id)
    throw new CliError(
      `Change ${id} is for wallet ${change.wallet.id}, not ${wallet}. Nothing was decided`,
    );
  return change;
}

/** Not signed in with the owner's own key: `aomi login` is a connection. */
const notOwner = (error: unknown) =>
  error instanceof AomiApiError &&
  (error.status === 401 || error.status === 403);

/** What a refused write or decision means here; anything else is rethrown. */
function refusal(error: unknown, url: string): never {
  if (error instanceof AomiApiError) {
    if (error.code === RULE_ERROR_CODES.changed)
      throw new CliError("The rules changed: aomi rules");
    if (error.code === RULE_ERROR_CODES.changeNotOpen)
      throw new CliError("It was already decided: aomi rules");
    if (error.code === RULE_ERROR_CODES.changeExpired)
      throw new CliError("It expired: aomi rules");
    if (notOwner(error))
      throw new CliError(`This sign-in can't decide it; open ${url}`, 3);
  }
  throw error;
}

const decide =
  (answer: "approve" | "decline", done: string) =>
  async (flags: Flags, id: string): Promise<void> => {
    const aomi = await connect(flags);
    await open(aomi, id, flags);
    try {
      const result = await aomi.account.rules.answerChange(id, answer);
      const signs = toSign(result, flags);
      if (flags.json) return json(result);
      out(done);
      if (signs) out(signs);
      rulesLines(result.rules).forEach((line) => out(line));
    } catch (error) {
      refusal(error, changeUrl(flags, id));
    }
  };

/** `aomi rules approve <id>`: the change applies. */
export const approve = decide("approve", "Saved");

/** `aomi rules decline <id>`: the rules stay as they are. */
export const decline = decide("decline", "Rejected");

/**
 * With the owner's own key an edit is saved at once. Any other sign-in, an
 * `aomi login` too, files it and prints the link where the owner answers.
 * Waiting exits 3.
 */
async function change(
  flags: Flags,
  aomi: Aomi,
  held: AomiRules,
  edit: (rules: Draft) => Draft,
): Promise<void> {
  const { rules } = aomi.account;
  const { id } = held.wallet;
  const draft = rulesDraft(held);
  const next = { ...draft, rules: edit(draft.rules) };
  const result = await rules
    .save(id, next)
    .catch((error: unknown) => {
      if (!notOwner(error)) throw error;
      return rules.propose(id, next);
    })
    .catch((error: unknown) => {
      if (
        error instanceof AomiApiError &&
        error.code === RULE_ERROR_CODES.unchanged
      )
        return { status: "unchanged" as const, rules: held, sign: [] };
      return refusal(error, baseUrlOf(flags));
    });
  const filed = result.status === "waiting" ? result.rules.waiting : null;
  const signs = toSign(result, flags);
  if (filed) process.exitCode = 3;
  if (flags.json) return json(result);
  if (filed) {
    out("Waiting for you");
    changeLines(filed).forEach((line) => out(`  ${line}`));
    return out(`Save or reject it at ${changeUrl(flags, filed.id)}`);
  }
  out(result.status === "unchanged" ? "No change" : "Saved");
  if (signs) out(signs);
  rulesLines(result.rules).forEach((line) => out(line));
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A token by its symbol or catalog id; an asset id goes as it is. */
function tokenOf({ tokens }: AomiRuleCatalog, asked: string): string {
  const token = tokens.find(
    ({ id, symbol }) => same(id, asked) || same(symbol, asked),
  );
  if (token) return token.id;
  if (asked.includes("/")) return asked;
  throw usage(
    `No token ${asked}. Use a symbol, or an asset id like eip155:8453/erc20:0x…`,
  );
}

function chainOf({ chains }: AomiRuleCatalog, asked: string): string {
  const chain = chains.find(
    ({ id, name }) => same(id, asked) || same(name, asked),
  );
  if (chain) return chain.id;
  throw usage(
    `No chain ${asked}. Use ${chains.map(({ name }) => name.toLowerCase()).join(", ")}`,
  );
}

const isAddress = (value: string) =>
  /^0x[0-9a-fA-F]{40}$/.test(value) ||
  /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);

type Place =
  | { kind: "everywhere" }
  | { kind: "other-apps" }
  | { kind: "apps" | "addresses"; who: string; name: string; chains: string[] };

/** The place a command names: everywhere, other-apps, an app or an address. */
function placeOf(
  asked: string,
  held: AomiRules,
  catalog: AomiRuleCatalog,
): Place {
  if (same(asked, "everywhere")) return { kind: "everywhere" };
  if (same(asked, "other-apps")) return { kind: "other-apps" };
  const app = catalog.apps.find(
    ({ id, name }) => same(id, asked) || same(name, asked),
  );
  if (app)
    return { kind: "apps", who: app.id, name: app.name, chains: app.chains };
  const known = held.rules.addresses.find(
    ({ who, name }) =>
      sameRuleAddress(who, asked) || (name && same(name, asked)),
  );
  const who = known?.who ?? asked;
  if (known || isAddress(who))
    return {
      kind: "addresses",
      who,
      name: known?.name ?? who,
      // Every chain it can be on.
      chains: catalog.chains
        .map(({ id }) => id)
        .filter((id) => id.startsWith("solana:") !== who.startsWith("0x")),
    };
  // One the catalog no longer lists can still be removed.
  const gone = held.rules.apps.find(({ who }) => same(who, asked));
  if (gone)
    return { kind: "apps", who: gone.who, name: gone.who, chains: gone.chains };
  throw usage(
    `No place ${asked}. Use everywhere, other-apps, an app or an address`,
  );
}

const PLURAL: Record<string, AomiRulePer> = {
  tx: "transaction",
  daily: "day",
  weekly: "week",
};
function perOf(asked: string): AomiRulePer {
  const word = asked.toLowerCase();
  const per = PLURAL[word] ?? (word as AomiRulePer);
  if (RULE_PERS.includes(per)) return per;
  throw usage(`How often is one of ${RULE_PERS.join(", ")}`);
}
function actionOf(asked: string | undefined, { kind }: Place): AomiRuleAction {
  if (!asked) return kind === "addresses" ? "send" : "spend";
  const action = asked.toLowerCase().replace("-", "_") as AomiRuleAction;
  if (RULE_ACTIONS.includes(action)) return action;
  throw usage(
    `--action is one of ${RULE_ACTIONS.join(", ").replace("_", "-")}`,
  );
}

/** The limits with this one in place of the one that counts the same. */
function putLimit(
  limits: readonly AomiRuleLimitDraft[],
  limit: AomiRuleLimitDraft,
): AomiRuleLimitDraft[] {
  const counts = ({ action, token, per, position }: AomiRuleLimitDraft) =>
    [action, token, per, position].join();
  const at = limits.findIndex((one) => counts(one) === counts(limit));
  return at < 0
    ? [...limits, limit]
    : limits.map((one, index) =>
        index === at ? { ...one, amount: limit.amount } : one,
      );
}

async function reading(flags: Flags) {
  const aomi = await connect(flags);
  const [held, catalog] = await Promise.all([
    walletOf(aomi, flags).then((id) => aomi.account.rules.get(id)),
    aomi.account.rules.catalog(),
  ]);
  return { aomi, held, catalog };
}

/**
 * `aomi rules set <place> [<amount> <token> <per>]`: a limit, whether it asks,
 * and on which chains. A new app or address runs without asking.
 */
export async function set(
  flags: SetFlags,
  asked: string,
  amount?: string,
  token?: string,
  per?: string,
): Promise<void> {
  if (amount !== undefined && (!token || !per))
    throw usage("A limit is <amount> <token> <per>, like 100 USDC week");
  if (amount !== undefined && !(Number(amount) > 0 && /^[\d.]+$/.test(amount)))
    throw usage(`Not an amount: ${amount}`);
  const { aomi, held, catalog } = await reading(flags);
  const place = placeOf(asked, held, catalog);
  const limit: AomiRuleLimitDraft | undefined =
    amount === undefined
      ? undefined
      : {
          action: actionOf(flags.action, place),
          token: tokenOf(catalog, token!),
          amount,
          per: perOf(per!),
          ...(flags.market ? { position: flags.market } : {}),
        };
  const access =
    flags.ask === undefined ? undefined : flags.ask ? "ask" : "run";
  const chains = flags.on?.map((chain) => chainOf(catalog, chain));

  if (place.kind === "other-apps") {
    if (!access || limit)
      throw usage("aomi rules set other-apps --ask|--no-ask");
    return change(flags, aomi, held, (rules) => ({
      ...rules,
      other_apps: access,
    }));
  }
  if (place.kind === "everywhere") {
    if (!limit || access || chains)
      throw usage("aomi rules set everywhere <amount> <token> <per>");
    return change(flags, aomi, held, (rules) => ({
      ...rules,
      everywhere: putLimit(rules.everywhere, limit),
    }));
  }
  const { kind, who } = place;
  return change(flags, aomi, held, (rules) => {
    const was: Row | undefined = rules[kind].find((row) => row.who === who);
    const row: Row = {
      ...(was ?? { who, chains: place.chains, access: "run", limits: [] }),
      ...(flags.name ? { name: flags.name } : {}),
      ...(chains ? { chains } : {}),
      ...(access ? { access } : {}),
    };
    if (limit) row.limits = putLimit(row.limits, limit);
    return {
      ...rules,
      [kind]: was
        ? rules[kind].map((one) => (one === was ? row : one))
        : [...rules[kind], row],
    };
  });
}

/** `aomi rules raise <limit-id> <amount>`, as a trade over a limit names it. */
export async function raise(
  flags: Flags,
  id: string,
  amount: string,
): Promise<void> {
  const aomi = await connect(flags);
  const held = await aomi.account.rules.get(await walletOf(aomi, flags));
  if (!limitPlace(held.rules, id))
    throw new CliError(`No limit ${id} on this wallet: aomi rules`);
  const put = (limits: AomiRuleLimitDraft[]) =>
    limits.map((limit) => (limit.id === id ? { ...limit, amount } : limit));
  const rows = (list: Row[]) =>
    list.map((row) => ({ ...row, limits: put(row.limits) }));
  await change(flags, aomi, held, (rules) => ({
    ...rules,
    everywhere: put(rules.everywhere),
    apps: rows(rules.apps),
    addresses: rows(rules.addresses),
  }));
}

/**
 * `aomi rules remove <place> [<token>]`: an app or address with its limits,
 * or only its limits on one token.
 */
export async function remove(
  flags: SetFlags,
  asked: string,
  token?: string,
): Promise<void> {
  const { aomi, held, catalog } = await reading(flags);
  const place = placeOf(asked, held, catalog);
  if (place.kind === "other-apps")
    throw usage("aomi rules set other-apps --ask|--no-ask");
  if (place.kind === "everywhere" && !token)
    throw usage("aomi rules remove everywhere <token>");
  const row =
    place.kind === "everywhere"
      ? undefined
      : held.rules[place.kind].find(({ who }) => who === place.who);
  if (place.kind !== "everywhere" && !row)
    throw new CliError(`No rule for ${asked} on this wallet: aomi rules`);
  if (!token) {
    const { kind, who } = place as Extract<Place, { who: string }>;
    return change(flags, aomi, held, (rules) => ({
      ...rules,
      [kind]: rules[kind].filter((one) => one.who !== who),
    }));
  }
  const id = tokenOf(catalog, token);
  const action = flags.action && actionOf(flags.action, place);
  const goes = (limit: AomiRuleLimitDraft) =>
    limit.token === id && (!action || limit.action === action);
  if (!(row?.limits ?? held.rules.everywhere).some(goes))
    throw new CliError(`No limit on ${token} there: aomi rules`);
  const keep = (limits: AomiRuleLimitDraft[]) =>
    limits.filter((limit) => !goes(limit));
  return change(flags, aomi, held, (rules) =>
    place.kind === "everywhere"
      ? { ...rules, everywhere: keep(rules.everywhere) }
      : {
          ...rules,
          [place.kind]: rules[place.kind].map((one) =>
            one.who === place.who ? { ...one, limits: keep(one.limits) } : one,
          ),
        },
  );
}
