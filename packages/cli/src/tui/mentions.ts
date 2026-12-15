import {
  CombinedAutocompleteProvider,
  type AutocompleteItem,
  type AutocompleteProvider,
  type SlashCommand,
} from "@earendil-works/pi-tui";
import {
  appendCapabilityHints,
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
  type CapabilitySelection,
} from "@aomi-labs/client";
import type { Assets } from "./assets";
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
    ...packageMentions(packages),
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
  readonly triggerCharacters = ["@", "$"];
  private choices = new Map<string, CapabilitySelection>();
  reset() {
    this.choices.clear();
    this.picked.clear();
  }
  private readonly slash: CombinedAutocompleteProvider;
  private readonly picked = new Map<string, CapabilitySelection>();

  constructor(
    commands: SlashCommand[],
    private readonly catalog: () => readonly MentionItem[],
    private readonly source?: {
      ready: () => Promise<void>;
      assets: () => Assets;
      status: (message: string) => void;
    },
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
    const dollar = /(?:^|[\s([{<])\$(?!\d)([^\s$]*)$/u.exec(before);
    if ((at || dollar) && this.source) {
      const { signal } = options;
      const status = this.source.status;
      status(dollar ? "Loading assets…" : "Loading mentions…");
      const clear = () => status("");
      signal.addEventListener("abort", clear, { once: true });
      try {
        await this.source.ready();
        if (signal.aborted) return null;
        if (dollar) {
          const rows = await this.source
            .assets()
            .search(dollar[1]!, signal, this.kept(lines.join("\n")));
          if (signal.aborted) return null;
          this.choices.clear();
          const items = rows.map((row) => {
            const value = row.kind + ":" + row.id;
            this.choices.set(value, row);
            return {
              value,
              label: "$" + row.label,
              description: plain(row.description),
            };
          });
          status(
            items.length
              ? ""
              : dollar[1]
                ? "No matching assets"
                : "Type a token symbol to search",
          );
          return items.length ? { items, prefix: "$" + dollar[1] } : null;
        }
        clear();
      } catch {
        if (!signal.aborted) status("Search unavailable · try again");
        return null;
      }
    }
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
    if (!prefix.startsWith("@") && !prefix.startsWith("$"))
      return this.slash.applyCompletion(
        lines,
        cursorLine,
        cursorCol,
        item,
        prefix,
      );
    const mention = prefix.startsWith("$")
      ? this.choices.get(item.value)
      : this.catalog().find(
          (entry) => `${entry.kind}:${entry.id}` === item.value,
        );
    let tag = item.label;
    if (mention) {
      const prior = this.picked.get(tag);
      if (prior && prior.id !== mention.id && lines.join("\n").includes(tag)) {
        let n = 2;
        while (this.picked.has(tag + "#" + n)) n++;
        tag += "#" + n;
      }
      this.picked.set(tag, mention);
    }
    const line = lines[cursorLine] ?? "";
    const start = cursorCol - prefix.length;
    const text = tag + " ";
    const next = [...lines];
    next[cursorLine] = line.slice(0, start) + text + line.slice(cursorCol);
    return { lines: next, cursorLine, cursorCol: start + text.length };
  }

  private kept(text: string) {
    const tags = [...this.picked.keys()].sort((a, b) => b.length - a.length);
    const kept = new Set<CapabilitySelection>();
    for (let i = 0; i < text.length; i++) {
      if (!"@$".includes(text[i]!) || (i && !/[\s([{<]/u.test(text[i - 1]!)))
        continue;
      const tag = tags.find(
        (t) =>
          text.startsWith(t, i) &&
          !/[\p{L}\p{N}_#-]/u.test(text[i + t.length] ?? ""),
      );
      if (tag) {
        kept.add(this.picked.get(tag)!);
        i += tag.length - 1;
      }
    }
    return [...kept];
  }
  hint(text: string): string {
    const kept = this.kept(text);
    this.picked.clear();
    return appendCapabilityHints(text, capabilityHintPayload(kept));
  }
}
