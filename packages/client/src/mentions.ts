// "@" mentions and "$" tokens: what the composer's picker offers, how it
// ranks, and the model hint a send carries. The widget and the CLI share all
// of it.

import { isAgentSlug } from "./agent-card";
import { isPackageCapabilities } from "./package-capabilities";
import type { AomiPublicPackage } from "./types";

const HINTS_START = "<AOMI_UI_CAPABILITY_HINTS>";
const HINTS_END = "</AOMI_UI_CAPABILITY_HINTS>";

export type CapabilityKind =
  | "agent"
  | "package"
  | "chain"
  | "wallet"
  | "token"
  | "position";

export type CapabilityHint = {
  kind: CapabilityKind;
  id: string;
  label?: string;
  agentName?: string;
  /** One-based occurrences among tags sharing the same asset label. */
  tagPositions?: number[];
  /** A token: every deployment picked, `<chain>/<address>`; `id` is the first. */
  deployments?: string[];
  /** A portfolio pick carries the holders visible under the selected filters.
   * A registry search never implies a holding or signing authority. */
  holdings?: {
    deployment: string;
    wallet: string;
    ownership: "controlled" | "watched";
  }[];
  /** A position: the package that reads it (`aomi/aave`), which the turn
   * switches on. */
  package?: string;
  /** Display context only. Action permissions are checked by the server. */
  ownership?: "controlled" | "watched";
};

type CapabilityHintEnvelope = {
  capabilities: CapabilityHint[];
  removedAgents: CapabilityHint[];
};

const SAFE_ID = /^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,127}$/u;
/** A token's id: its CAIP-2 chain and its address, `eip155:8453/0x…`. */
const TOKEN_ID = /^[a-z0-9-]+:[a-zA-Z0-9-]+\/[a-zA-Z0-9]+$/u;

/** A position's key, as the portfolio API sends it: opaque, up to 256. */
const POSITION_ID = /^[a-zA-Z0-9][a-zA-Z0-9:._/#-]{0,255}$/u;

/** A position's label as the hint line can carry it: one line, no separators. */
const positionLabel = (value: string) =>
  value
    .replace(/[\r\n<>;=]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 100);

/** A ticker as the hint line can carry it: no spaces or separators. */
const tokenSymbol = (value: string) =>
  value.replace(/[^\p{L}\p{N}._+$-]/gu, "").slice(0, 32);

function tokenHoldings(raw: unknown, deployments: readonly string[]) {
  if (!Array.isArray(raw)) return [];
  const holdings = new Map<
    string,
    NonNullable<CapabilityHint["holdings"]>[number]
  >();
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const { deployment, wallet, ownership } = row as Record<string, unknown>;
    if (
      typeof deployment !== "string" ||
      !deployments.includes(deployment) ||
      typeof wallet !== "string"
    )
      continue;
    const evm = deployment.startsWith("eip155:");
    if (
      evm
        ? !/^0x[0-9a-f]{40}$/i.test(wallet)
        : !deployment.startsWith("solana:") ||
          !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)
    )
      continue;
    const key = deployment + "/" + (evm ? wallet.toLowerCase() : wallet);
    if (holdings.get(key)?.ownership === "watched") continue;
    holdings.set(key, {
      deployment,
      wallet,
      ownership: ownership === "controlled" ? "controlled" : "watched",
    });
  }
  return [...holdings.values()].slice(0, deployments.length * 10);
}

function tagPositions(raw: unknown) {
  if (!Array.isArray(raw)) return {};
  const positions = raw
    .slice(0, 256)
    .filter((n): n is number => Number.isSafeInteger(n) && n > 0 && n <= 256);
  return positions.length ? { tagPositions: positions } : {};
}

function parseHint(raw: unknown): CapabilityHint | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  // Messages saved before skills folded into packages still carry `skill`.
  const kind = candidate.kind === "skill" ? "package" : candidate.kind;
  const id = candidate.id;
  if (kind === "position") {
    if (typeof id !== "string" || !POSITION_ID.test(id)) return null;
    const label =
      typeof candidate.label === "string" ? positionLabel(candidate.label) : "";
    const pkg =
      typeof candidate.package === "string" && SAFE_ID.test(candidate.package)
        ? candidate.package
        : "";
    return {
      kind,
      id,
      ...tagPositions(candidate.tagPositions),
      ...(label ? { label } : {}),
      ...(pkg ? { package: pkg } : {}),
      ...(candidate.ownership === "controlled" ||
      candidate.ownership === "watched"
        ? { ownership: candidate.ownership }
        : {}),
    };
  }
  if (
    (kind !== "agent" &&
      kind !== "package" &&
      kind !== "chain" &&
      kind !== "wallet" &&
      kind !== "token") ||
    typeof id !== "string" ||
    !SAFE_ID.test(id) ||
    (kind === "token" && !TOKEN_ID.test(id))
  ) {
    return null;
  }
  const label =
    typeof candidate.label !== "string"
      ? undefined
      : kind === "token"
        ? tokenSymbol(candidate.label)
        : candidate.label
            .replace(/[\r\n<>]/gu, " ")
            .trim()
            .slice(0, 100);
  if (kind === "token") {
    const deployments = [
      ...new Set([
        id,
        ...strings(candidate.deployments).filter(
          (entry) => SAFE_ID.test(entry) && TOKEN_ID.test(entry),
        ),
      ]),
    ].slice(0, 16);
    const holdings = tokenHoldings(candidate.holdings, deployments);
    return {
      kind,
      id,
      ...tagPositions(candidate.tagPositions),
      ...(label ? { label } : {}),
      deployments,
      ...(holdings.length ? { holdings } : {}),
    };
  }
  const agentName =
    kind === "agent" &&
    typeof candidate.agentName === "string" &&
    SAFE_ID.test(candidate.agentName)
      ? candidate.agentName
      : undefined;
  return {
    kind,
    id,
    ...(label ? { label } : {}),
    ...(agentName ? { agentName } : {}),
  };
}

function parseEnvelope(raw: unknown): CapabilityHintEnvelope | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  if (!Array.isArray(candidate.capabilities)) {
    return null;
  }

  const capabilities = candidate.capabilities
    .map(parseHint)
    .filter((hint): hint is CapabilityHint => hint !== null)
    .slice(0, 16);
  const removedAgents = Array.isArray(candidate.removedAgents)
    ? candidate.removedAgents
        .map(parseHint)
        .filter(
          (hint): hint is CapabilityHint =>
            hint?.kind === "agent" &&
            !capabilities.some(
              (selected) =>
                selected.kind === "agent" && selected.id === hint.id,
            ),
        )
        .slice(0, 16)
    : [];
  if (capabilities.length === 0 && removedAgents.length === 0) return null;
  return { capabilities, removedAgents };
}

/**
 * Expand frontend-only capability chips into a bounded model hint. The ids
 * originate in Aomi catalogs, are validated above, and remain preferences —
 * the runtime's existing compatibility and authorization gates still win.
 */
export function appendCapabilityHints(text: string, raw: unknown): string {
  const envelope = parseEnvelope(raw);
  if (!envelope) return text;

  const byKind = (kind: CapabilityKind) =>
    envelope.capabilities
      .filter((hint) => hint.kind === kind)
      .map((hint) => hint.id);
  const agents = byKind("agent");
  const packages = byKind("package");
  const chains = byKind("chain");
  const lines = [
    HINTS_START,
    "User tags provide context only. Choose tools based on the request.",
  ];
  if (agents.length > 0)
    lines.push(`Preferred agent ids: ${agents.join(", ")}.`);
  for (const hint of envelope.capabilities.filter(
    (hint) => hint.kind === "agent",
  )) {
    lines.push(`User selected agent: ${hint.label ?? hint.id}.`);
  }
  for (const hint of envelope.removedAgents) {
    lines.push(
      `User removed agent selection: ${hint.label ?? hint.id} (${hint.id}). Avoid using this agent for this turn. This removal guidance applies only to this turn.`,
    );
  }
  for (const hint of envelope.capabilities.filter(
    (hint) => hint.kind === "agent",
  )) {
    const slug = hint.id.startsWith("agent:") ? hint.id.slice(6) : "";
    if (!isAgentSlug(slug)) continue;
    lines.push(
      `Selected agent task target: ${JSON.stringify({ agent: slug })}`,
    );
  }
  if (packages.length > 0) {
    lines.push(`Preferred package ids: ${packages.join(", ")}.`);
  }
  if (chains.length > 0) {
    lines.push(`Preferred execution chain ids: ${chains.join(", ")}.`);
  }
  const wallets = envelope.capabilities.filter(
    (hint) => hint.kind === "wallet",
  );
  if (wallets.length > 0) {
    lines.push(`Preferred wallet ids: ${wallets.map((w) => w.id).join(", ")}.`);
    for (const wallet of wallets) {
      lines.push(
        `User tagged wallet ${wallet.id}${wallet.label ? ` (${JSON.stringify(wallet.label)})` : ""}.`,
      );
    }
    lines.push(
      "Each wallet_id in [[WALLETS]] corresponds to a chain family. Tagging a wallet never signs or changes signing rules.",
    );
  }
  const tokens = envelope.capabilities.filter((hint) => hint.kind === "token");
  if (tokens.length > 0) {
    lines.push(`${TOKENS_PREFIX}${tokens.map(tokenHintText).join("; ")}.`);
    const holdings = tokens.flatMap((token) => token.holdings ?? []);
    if (holdings.length) {
      lines.push(
        "Watched holdings are read-only. Verify control and current spendable balances before acting.",
      );
      for (const [ownership, prefix] of holdingLines) {
        const entries = holdings
          .filter((holding) => holding.ownership === ownership)
          .map(({ deployment, wallet }) => `${deployment} = ${wallet}`);
        if (entries.length) lines.push(`${prefix}${entries.join("; ")}.`);
      }
    }
  }
  const positions = envelope.capabilities.filter(
    (hint) => hint.kind === "position",
  );
  if (positions.length > 0) {
    lines.push(
      `${POSITIONS_PREFIX}${positions.map((hint) => `${hint.label || "?"} = ${hint.id}`).join("; ")}.`,
      'To refresh a selected position, call portfolio_read with view="positions", its exact key and fresh=true. Watched or unknown wallets are read-only. Verify control and spendable balances before acting on a controlled wallet.',
    );
    positions.forEach((hint, index) => {
      if (hint.package)
        lines.push(
          `Related package for position ${index + 1}: ${hint.package}.`,
        );
    });
    for (const [ownership, prefix] of ownershipLines) {
      const keys = positions
        .filter((hint) => hint.ownership === ownership)
        .map((hint) => hint.id);
      if (keys.length) lines.push(`${prefix}${keys.join(", ")}.`);
    }
  }
  // Keep the unique asset records above, including their ownership information.
  // Only ambiguous repeated labels need a separate occurrence order.
  [...tokens, ...positions].forEach((hint, index) => {
    if (hint.tagPositions?.length)
      lines.push(
        `Asset ${index + 1} tag positions: ${hint.tagPositions.join(", ")}.`,
      );
  });
  lines.push(HINTS_END);
  return `${text.trimEnd()}\n\n${lines.join("\n")}`;
}

const TOKENS_PREFIX = "Tokens picked: ";
const POSITIONS_PREFIX = "Positions picked: ";
const holdingLines = [
  ["watched", "Watched token holdings: "],
  ["controlled", "Controlled token holdings: "],
] as const;
const ownershipLines = [
  ["watched", "Watched positions: "],
  ["controlled", "Controlled positions: "],
] as const;

/** The positions a hint block's "Positions picked" line names. */
function positionHints(lines: readonly string[]): CapabilityHint[] {
  const line = lines.find((candidate) =>
    candidate.startsWith(POSITIONS_PREFIX),
  );
  if (!line?.endsWith(".")) return [];
  return line
    .slice(POSITIONS_PREFIX.length, -1)
    .split("; ")
    .flatMap((entry, index) => {
      const split = entry.lastIndexOf(" = ");
      if (split < 0) return [];
      const label = entry.slice(0, split);
      const id = entry.slice(split + 3);
      const ownership = ownershipLines.find(([, prefix]) =>
        lines.some(
          (line) =>
            line.startsWith(prefix) &&
            line.endsWith(".") &&
            line.slice(prefix.length, -1).split(", ").includes(id),
        ),
      )?.[0];
      const prefix = `Related package for position ${index + 1}: `;
      const pkg = lines.find((line) => line.startsWith(prefix));
      const hint = parseHint({
        kind: "position",
        package: pkg?.slice(prefix.length, -1),
        id,
        ownership,
        label: label === "?" ? undefined : label,
      });
      return hint ? [hint] : [];
    })
    .slice(0, 16);
}

/** `USDC (Aomi registry) = eip155:8453/0x833…, solana:mainnet-beta/EPjF…`. */
function tokenHintText(hint: CapabilityHint): string {
  return `${hint.label || "?"} (Aomi registry) = ${(hint.deployments ?? [hint.id]).join(", ")}`;
}

/** The tokens a hint block's "Tokens picked" line names. */
function tokenHints(lines: readonly string[]): CapabilityHint[] {
  const line = lines.find((candidate) => candidate.startsWith(TOKENS_PREFIX));
  if (!line?.endsWith(".")) return [];
  const holdings = holdingLines.flatMap(([ownership, prefix]) => {
    const entries = lines.find((entry) => entry.startsWith(prefix));
    if (!entries?.endsWith(".")) return [];
    return entries
      .slice(prefix.length, -1)
      .split("; ")
      .map((entry) => {
        const [deployment, wallet] = entry.split(" = ");
        return { deployment, wallet, ownership };
      });
  });
  return line
    .slice(TOKENS_PREFIX.length, -1)
    .split("; ")
    .flatMap((entry) => {
      const [, symbol, entries] =
        entry.match(/^(\S+) \(Aomi registry\) = (\S.*)$/u) ?? [];
      if (!entries) return [];
      const deployments = entries.split(", ");
      const hint = parseHint({
        kind: "token",
        id: deployments[0],
        label: symbol === "?" ? undefined : symbol,
        deployments,
        holdings,
      });
      return hint ? [hint] : [];
    })
    .slice(0, 16);
}

/** Keep the model-only hint out of optimistic and durable user bubbles. */
export function stripCapabilityHints(text: string): string {
  const start = text.lastIndexOf(`\n\n${HINTS_START}`);
  if (start < 0) return text;
  const suffix = text.slice(start + 2);
  if (!suffix.endsWith(HINTS_END)) return text;
  return text.slice(0, start).trimEnd();
}

const HINT_LINES = [
  ["agent", "Preferred agent ids: "],
  ["package", "Preferred package ids: "],
  // Messages saved before skills folded into packages.
  ["package", "Preferred skill ids: "],
  ["chain", "Preferred execution chain ids: "],
  ["wallet", "Preferred wallet ids: "],
] as const satisfies readonly (readonly [CapabilityKind, string])[];

/** Recover the validated capability identities used by a user message. */
export function extractCapabilityHints(text: string): CapabilityHint[] {
  const start = text.lastIndexOf(`\n\n${HINTS_START}`);
  if (start < 0) return [];
  const suffix = text.slice(start + 2);
  if (!suffix.endsWith(HINTS_END)) return [];

  const lines = suffix.split("\n");
  const picks = [...tokenHints(lines), ...positionHints(lines)];
  for (const line of lines) {
    const order = /^Asset (\d+) tag positions: ([\d, ]+)\.$/u.exec(line);
    if (!order) continue;
    const hint = picks[Number(order[1]) - 1];
    if (hint)
      Object.assign(hint, tagPositions(order[2].split(", ", 256).map(Number)));
  }
  const preferences = HINT_LINES.flatMap(([kind, prefix]) => {
    const line = lines.find((candidate) => candidate.startsWith(prefix));
    if (!line?.endsWith(".")) return [];
    return line
      .slice(prefix.length, -1)
      .split(", ")
      .filter((id) => SAFE_ID.test(id))
      .slice(0, 16)
      .map((id) => ({ kind, id }));
  });
  return [...preferences, ...picks].slice(0, 16);
}

/** A picker row: a capability a person can tag with "@". */
export type MentionItem = {
  kind: CapabilityKind;
  id: string;
  label: string;
  description?: string;
  searchText: string;
  /** An agent: its registered name, kept for the task target. */
  agentName?: string;
  /** A wallet: the `w_N` id of each of its addresses (EVM, SVM). */
  walletIds?: readonly string[];
  /** Test and local networks stay out of the picker until searched for. */
  testnet?: boolean;
  disabled?: boolean;
};

export type MentionGroup<T extends MentionItem = MentionItem> = {
  kind: CapabilityKind;
  label: string;
  items: T[];
};

const BARE_MENTION_LIMIT = 4;
const TESTNET_QUERY =
  /test|sepolia|devnet|holesky|goerli|amoy|fuji|local|anvil/;
const MENTION_GROUPS = [
  { kind: "agent", label: "Agents" },
  { kind: "package", label: "Packages" },
  { kind: "chain", label: "Chains" },
  { kind: "wallet", label: "Wallets" },
] as const;

/**
 * The picker's sections for an "@" query. A bare "@" previews a few of each
 * section so Chains isn't buried; typing searches everything. Test networks
 * appear only when searched for. Within a section, an exact id comes first,
 * then a name or id that starts with the query. A wallet matching the query
 * comes first (a typed name most likely means a wallet), else a chain named
 * by the query.
 */
export function mentionGroups<T extends MentionItem>(
  items: readonly T[],
  query: string,
): MentionGroup<T>[] {
  const needle = query.trim().toLowerCase();
  const wantsTestnets = TESTNET_QUERY.test(needle);
  const matching = items.filter(
    (item) =>
      (!item.testnet || wantsTestnets) &&
      (!needle ||
        `${item.label} ${item.searchText}`.toLowerCase().includes(needle)),
  );
  const named = (item: T) =>
    Boolean(needle) && item.label.toLowerCase().startsWith(needle);
  // The id's last segment, so "aomi/lst" answers "@lst".
  const leaf = (item: T) => item.id.toLowerCase().split("/").pop() ?? "";
  // An exact id first, then a name or id that starts with the query.
  const rank = (item: T) =>
    !needle
      ? 0
      : leaf(item) === needle
        ? 0
        : named(item) || leaf(item).startsWith(needle)
          ? 1
          : 2;
  const groups = MENTION_GROUPS.map((group) => {
    const groupItems = matching
      .filter((item) => item.kind === group.kind)
      .sort((a, b) => rank(a) - rank(b));
    return {
      ...group,
      items: needle ? groupItems : groupItems.slice(0, BARE_MENTION_LIMIT),
    };
  });
  const [agents, packages, chains, wallets] = groups as [
    MentionGroup<T>,
    MentionGroup<T>,
    MentionGroup<T>,
    MentionGroup<T>,
  ];
  const others = chains.items.some(named)
    ? [chains, agents, packages]
    : [agents, packages, chains];
  const ordered = needle ? [wallets, ...others] : [...others, wallets];
  return ordered.filter((group) => group.items.length > 0);
}

const TESTNET_NAME =
  /sepolia|testnet|devnet|holesky|goerli|amoy|fuji|anvil|localhost/i;

/** Test and local EVM networks, which the picker hides until searched for. */
export function isTestnetChain(chain: {
  id: number;
  name: string;
  testnet?: boolean;
}): boolean {
  return (
    Boolean(chain.testnet) ||
    chain.id === 31337 ||
    TESTNET_NAME.test(chain.name)
  );
}

/**
 * Packages as "@" rows, once each, found by name, id, description and skills.
 * A signed-in picker passes the account's packages that are on; a guest's,
 * the public catalog.
 */
export function packageMentions(
  rows: readonly AomiPublicPackage[],
): MentionItem[] {
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    if (seen.has(row.id)) return [];
    seen.add(row.id);
    return [
      {
        kind: "package" as const,
        id: row.id,
        label: row.display_name,
        description: conciseSkillDescription(row.description),
        searchText: `${row.id} ${row.description} ${row.skills
          .map((skill) => `${skill.id} ${skill.description}`)
          .join(" ")}`,
      },
    ];
  });
}

/** A tagged capability as the send carries it. */
export type CapabilitySelection = {
  kind: CapabilityKind;
  id: string;
  label?: string;
  agentName?: string;
  /** A wallet: the `w_N` id of each address, one hint apiece. */
  walletIds?: readonly string[];
  /** A token: every deployment, `<chain>/<address>`. */
  deployments?: readonly string[];
  holdings?: CapabilityHint["holdings"];
  tagPositions?: CapabilityHint["tagPositions"];
  /** A position: the package that reads it. */
  package?: string;
  /** Display context only. Action permissions are checked by the server. */
  ownership?: "controlled" | "watched";
};

/** What a send's mentions become: the envelope `appendCapabilityHints` reads. */
export function capabilityHintPayload(
  selections: readonly CapabilitySelection[],
  removedAgents: readonly CapabilitySelection[] = [],
):
  | { capabilities: CapabilityHint[]; removedAgents?: CapabilityHint[] }
  | undefined {
  if (selections.length === 0 && removedAgents.length === 0) return undefined;
  return {
    ...(removedAgents.length
      ? {
          removedAgents: removedAgents.map(({ id, label }) => ({
            kind: "agent" as const,
            id,
            ...(label ? { label } : {}),
          })),
        }
      : {}),
    capabilities: selections.flatMap(
      ({
        kind,
        id,
        label,
        agentName,
        walletIds,
        deployments,
        holdings,
        tagPositions,
        package: pkg,
        ownership,
      }) =>
        (kind === "wallet" && walletIds?.length ? walletIds : [id]).map(
          (hintId) => ({
            kind,
            id: hintId,
            ...(tagPositions?.length ? { tagPositions } : {}),
            ...((kind === "agent" ||
              kind === "wallet" ||
              kind === "token" ||
              kind === "position") &&
            label
              ? { label }
              : {}),
            ...(kind === "agent" && agentName ? { agentName } : {}),
            ...(kind === "token"
              ? { deployments: [...(deployments ?? [id])] }
              : {}),
            ...(kind === "token" && holdings?.length ? { holdings } : {}),
            ...(kind === "position" && pkg ? { package: pkg } : {}),
            ...(kind === "position" && ownership ? { ownership } : {}),
          }),
        ),
    ),
  };
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

// Packages, as the public catalog lists them.

function parsePublicPackage(value: unknown): AomiPublicPackage | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.display_name !== "string")
    return null;
  return {
    id: row.id,
    display_name: row.display_name,
    description: typeof row.description === "string" ? row.description : "",
    icon_url: typeof row.icon_url === "string" ? row.icon_url : null,
    chains: strings(row.chains),
    tags: strings(row.tags),
    tool_count: typeof row.tool_count === "number" ? row.tool_count : 0,
    skills: Array.isArray(row.skills)
      ? row.skills.flatMap((skill) =>
          skill && typeof skill === "object" && typeof skill.id === "string"
            ? [
                {
                  id: skill.id,
                  description:
                    typeof skill.description === "string"
                      ? skill.description
                      : "",
                },
              ]
            : [],
        )
      : [],
    ...(isPackageCapabilities(row.capabilities) && {
      capabilities: row.capabilities,
    }),
    verified: row.verified === true,
    source: row.source === "host" ? "host" : "registry",
  };
}

/** `/api/public/catalog/packages`: the listed packages anyone may read. */
export function parsePackageCatalog(value: unknown): AomiPublicPackage[] {
  if (!value || typeof value !== "object") return [];
  const rows = (value as Record<string, unknown>).packages;
  if (!Array.isArray(rows)) return [];
  return rows
    .map(parsePublicPackage)
    .filter((row): row is AomiPublicPackage => row !== null);
}

/** Brand spellings that title-casing the ID would get wrong. */
const BRAND_LABELS: Record<string, string> = {
  common_erc20: "ERC20",
  defillama: "DefiLlama",
  aomi_bridge: "Bridge",
  aomi_swap: "Swap",
  lifi_swap: "LI.FI",
  rwa: "RWA",
  spl_token: "SPL Token",
  xstocks: "xStocks",
};

/** The brand spelling for a normalized (lowercase, `_`-joined) skill ID. */
export function skillBrandLabel(id: string): string | undefined {
  return Object.hasOwn(BRAND_LABELS, id) ? BRAND_LABELS[id] : undefined;
}

/** Keep routing IDs intact; only the final segment is a display label. */
export function skillLabel(skill: { name: string }): string {
  const name = skill.name.split("/").pop() ?? skill.name;
  const id = name.toLowerCase();
  const brand = skillBrandLabel(id);
  if (brand) return brand;

  return name
    .split(/[-_\s]+/u)
    .filter(Boolean)
    .map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`)
    .join(" ");
}

const CHAIN_CONTEXT =
  /\s+(?:on|from|across)\s+(?:Ethereum|Arbitrum(?: One)?|Optimism|OP Mainnet|Polygon|Base|Linea|Monad|MegaETH|Robinhood|Solana)\b.*$/iu;

/** Turn registry prose into a quiet one-line capability summary for pickers. */
export function conciseSkillDescription(description: string): string {
  const original = description.trim();
  if (!original) return "";

  let summary = original
    .split(/\n|(?<=[.!?])\s/u, 1)[0]!
    .replace(
      /^use (?:this skill )?when (?:the )?users? (?:want|wants|need|needs) (?:to\s+)?/iu,
      "",
    )
    .replace(/\s+[—;].*$/u, "")
    .replace(/\s+via\s+.*$/iu, "")
    .replace(CHAIN_CONTEXT, "")
    .replace(/\bERC20\b/giu, "ERC-20")
    .replace(/[.!?]+$/u, "")
    .trim();

  if (!summary) summary = original;
  summary = `${summary[0]?.toUpperCase() ?? ""}${summary.slice(1)}`;
  if (summary.length <= 64) return summary;

  const boundary = summary.lastIndexOf(" ", 61);
  return `${summary.slice(0, boundary >= 42 ? boundary : 61).trimEnd()}…`;
}
