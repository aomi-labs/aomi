import {
  CombinedAutocompleteProvider,
  type AutocompleteItem,
  type AutocompleteProvider,
  type SlashCommand,
} from "@earendil-works/pi-tui";
import {
  mentionTurn,
  capabilityHintPayload,
  CHAIN_NAMES,
  isTestnetChain,
  mentionGroups,
  packageMentions,
  parsePackageCatalog,
  resolveAgentIdentity,
  shortAddress,
  SUPPORTED_CHAIN_IDS,
  type AgentCard,
  type Aomi,
  type AomiAccountWallet,
  type AomiPublicPackage,
  type MentionItem,
} from "@aomi-labs/client";
import { plain } from "../trace";

/** Everything "@" can tag, as the composer's picker lists it. */
export async function mentionCatalog(
  aomi: Aomi,
  thread: string,
  agents: readonly AgentCard[] = [],
): Promise<MentionItem[]> {
  const [packages, wallets] = await Promise.all([
    // Signed in: the thread's packages that are on (`aomi/main`'s before the
    // thread is stored). A guest: the public catalog.
    aomi.auth.mode === "guest"
      ? aomi.raw
          .getPublicCatalog("packages")
          .then(parsePackageCatalog)
          .catch(() => [] as AomiPublicPackage[])
      : aomi.account.packages
          .list({ threadId: thread })
          .catch(() => aomi.account.packages.list())
          .then((catalog) => catalog.packages.filter((row) => row.enabled))
          .catch(() => [] as AomiPublicPackage[]),
    aomi.auth.mode === "guest"
      ? []
      : aomi.account.wallets.list().catch(() => [] as AomiAccountWallet[]),
  ]);
  const chainName = (id: number) => CHAIN_NAMES[id] ?? String(id);
  const items: MentionItem[] = [
    ...agents.map((card): MentionItem => {
      const { displayName } = resolveAgentIdentity(card);
      return {
        kind: "agent",
        id: `agent:${card.agent}`,
        label: displayName,
        description: card.agent,
        agentName: card.agent,
        searchText: `${card.agent} ${card.display_name}`,
      };
    }),
    ...packageMentions(packages, aomi.auth.mode !== "guest"),
    ...SUPPORTED_CHAIN_IDS.map(
      (id): MentionItem => ({
        kind: "chain",
        id: `eip155:${id}`,
        label: chainName(id),
        description: `EVM · chain ${id}`,
        searchText: `${chainName(id)} evm ${id}`,
        testnet: isTestnetChain({ id, name: chainName(id) }),
      }),
    ),
    {
      kind: "chain",
      id: "solana:solana-mainnet",
      label: "Solana",
      description: "Solana network · mainnet",
      searchText: "Solana solana svm solana-mainnet",
    },
    ...walletItems(wallets),
  ];
  // Drawn, and typed into the editor, beside a pending decision.
  return items.map((item) => ({
    ...item,
    label: plain(item.label),
    ...(item.description && { description: plain(item.description) }),
  }));
}

/** The account's wallets, one entry per wallet: an agent wallet's EVM and SVM keys are one. */
export function walletGroups(
  wallets: readonly AomiAccountWallet[],
): AomiAccountWallet[][] {
  // As the account list groups them: an agent wallet's keys, a login's
  // embedded pair, or same-named keys from one wallet app; one per family.
  const keyOf = (wallet: AomiAccountWallet) =>
    wallet.kind === "agent"
      ? `agent:${wallet.agent_wallet_id ?? wallet.id}`
      : wallet.kind === "embedded" && wallet.provider
        ? `login:${wallet.provider}`
        : `${wallet.kind}:${wallet.browser_app ?? ""}:${wallet.label}`;
  const groups: { key: string; own: AomiAccountWallet[] }[] = [];
  for (const wallet of wallets) {
    const key = keyOf(wallet);
    const group = groups.find(
      (entry) =>
        entry.key === key &&
        !entry.own.some((other) => other.family === wallet.family),
    );
    if (group) group.own.push(wallet);
    else groups.push({ key, own: [wallet] });
  }
  return groups.map((group) => group.own);
}

function walletItems(wallets: readonly AomiAccountWallet[]): MentionItem[] {
  return walletGroups(wallets).map((own) => ({
    kind: "wallet",
    id: own[0]!.id,
    walletIds: own.map((wallet) => wallet.id),
    label: own[0]!.label,
    description: own
      .map((wallet) => `${shortAddress(wallet.address)} ${wallet.family}`)
      .join(" · "),
    searchText: `${own[0]!.label} ${own.map((wallet) => wallet.address).join(" ")}`,
  }));
}

/** An "@" being typed right before the cursor, and its query. */
const AT = /(?:^|[\s([{<`])@([^\s@]*)$/u;

/**
 * Slash commands as pi-tui completes them, and "@" over the mention catalog,
 * ranked as the composer's picker ranks it. Picked mentions are remembered
 * until `hint` turns them into the send's model hint.
 */
export class MentionAutocomplete implements AutocompleteProvider {
  readonly triggerCharacters = ["@"];
  private readonly slash: CombinedAutocompleteProvider;
  private readonly picked = new Map<string, MentionItem>();

  constructor(
    commands: SlashCommand[],
    private readonly catalog: () => readonly MentionItem[],
  ) {
    this.slash = new CombinedAutocompleteProvider(commands, process.cwd());
  }

  async getSuggestions(
    lines: string[],
    cursorLine: number,
    cursorCol: number,
    options: { signal: AbortSignal; force?: boolean },
  ) {
    const before = (lines[cursorLine] ?? "").slice(0, cursorCol);
    const at = AT.exec(before);
    if (!at)
      return lines.join("\n").trimStart().startsWith("/")
        ? this.slash.getSuggestions(lines, cursorLine, cursorCol, options)
        : null;
    const items = mentionGroups(this.catalog(), at[1]!).flatMap((group) =>
      group.items.map(
        (item): AutocompleteItem => ({
          value: `${item.kind}:${item.id}`,
          label: `@${item.label}`,
          description: [group.label.replace(/s$/u, ""), item.description]
            .filter(Boolean)
            .join(" · "),
        }),
      ),
    );
    return items.length ? { items, prefix: `@${at[1]}` } : null;
  }

  applyCompletion(
    lines: string[],
    cursorLine: number,
    cursorCol: number,
    item: AutocompleteItem,
    prefix: string,
  ) {
    if (!prefix.startsWith("@"))
      return this.slash.applyCompletion(
        lines,
        cursorLine,
        cursorCol,
        item,
        prefix,
      );
    const mention = this.catalog().find(
      (entry) => `${entry.kind}:${entry.id}` === item.value,
    );
    if (mention) this.picked.set(mention.label, mention);
    const line = lines[cursorLine] ?? "";
    const start = cursorCol - prefix.length;
    const text = `${item.label} `;
    const next = [...lines];
    next[cursorLine] = line.slice(0, start) + text + line.slice(cursorCol);
    return { lines: next, cursorLine, cursorCol: start + text.length };
  }

  /** Consume the picks still in the draft and the current thread's catalog. */
  take(text: string) {
    const kept = [...this.picked.values()].filter(
      (item) =>
        text.includes(`@${item.label}`) &&
        (!item.packageEnabled || this.catalog().includes(item)),
    );
    this.picked.clear();
    return mentionTurn(text, capabilityHintPayload(kept));
  }
}
