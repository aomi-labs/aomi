// "@" mentions and "$" tokens: what the composer's picker offers, how it
// ranks, and the model hint a send carries. The widget and the CLI share all
// of it.

import { isAgentSlug } from "./agent-card";
import { isPackageCapabilities } from "./package-capabilities";
import type { AomiPublicPackage } from "./types";

const HINTS_START = "<AOMI_UI_CAPABILITY_HINTS>";
const HINTS_END = "</AOMI_UI_CAPABILITY_HINTS>";

export type CapabilityKind = "agent" | "package" | "chain" | "wallet" | "token";

/** How far Aomi vouches for a token: `verified` is the registry's; `listed`
 * and `market` (found on a list or a market) are unverified. */
export type TokenTier = "verified" | "listed" | "market";

export type CapabilityHint = {
  kind: CapabilityKind;
  id: string;
  label?: string;
  agentName?: string;
  /** A token: its tier, and whether its symbol copies a vouched ticker. */
  tier?: TokenTier;
  lookalike?: boolean;
};

type CapabilityHintEnvelope = {
  capabilities: CapabilityHint[];
  removedAgents: CapabilityHint[];
};

const SAFE_ID = /^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,127}$/u;
/** A token's id: its CAIP-2 chain and its address, `eip155:8453/0x…`. */
const TOKEN_ID = /^[a-z0-9-]+:[a-zA-Z0-9-]+\/[a-zA-Z0-9]+$/u;
const TOKEN_TIERS: readonly TokenTier[] = ["verified", "listed", "market"];

const isTokenTier = (value: unknown): value is TokenTier =>
  TOKEN_TIERS.includes(value as TokenTier);

/** A ticker as the hint line can carry it: no spaces or separators. */
const tokenSymbol = (value: string) =>
  value.replace(/[^\p{L}\p{N}._+$-]/gu, "").slice(0, 32);

function parseHint(raw: unknown): CapabilityHint | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  // Messages saved before skills folded into packages still carry `skill`.
  const kind = candidate.kind === "skill" ? "package" : candidate.kind;
  const id = candidate.id;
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
    return {
      kind,
      id,
      ...(label ? { label } : {}),
      tier: isTokenTier(candidate.tier) ? candidate.tier : "market",
      ...(candidate.lookalike === true ? { lookalike: true } : {}),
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
    "These are capability preferences selected by the user in the Aomi UI.",
  ];
  if (agents.length > 0)
    lines.push(`Preferred agent ids: ${agents.join(", ")}.`);
  for (const hint of envelope.capabilities.filter(
    (hint) => hint.kind === "agent",
  )) {
    lines.push(
      `User selected agent: ${hint.label ?? hint.id}. Use this agent for relevant work; do not silently substitute another agent.`,
    );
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
  if (lines.some((line) => line.startsWith("Selected agent task target:"))) {
    lines.push(
      "For work addressed to a selected agent, including requests to list its tools, call `task` with a work order in `tasks` using that target and the user's request as `prompt`.",
      "Copy the selected agent task target exactly. Display labels must not be used as task agent names; use the canonical agent slug.",
      "Agent-specific tools are loaded in the selected child, not in your own tool list. Do not infer agent availability from your own tool list; report an actual task failure if the selected agent cannot be loaded. Existing authorization and compatibility checks still apply.",
    );
  }
  if (packages.length > 0) {
    lines.push(`Preferred package ids: ${packages.join(", ")}.`);
    for (const hint of envelope.capabilities.filter(
      (hint) => hint.kind === "package",
    )) {
      lines.push(
        `The user mentioned @${hint.label ?? hint.id} (${hint.id}); activate it if it fits the request.`,
      );
    }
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
      "Act for a tagged wallet by passing its id as wallet_id on that call; the ids are in [[WALLETS]]. A wallet tagged with two ids (same name) is one wallet with an address per chain family: pass the id whose family matches the call. Tagging a wallet never signs: its own signing rules still apply.",
    );
  }
  const tokens = envelope.capabilities.filter((hint) => hint.kind === "token");
  if (tokens.length > 0) {
    lines.push(
      `${TOKENS_PREFIX}${tokens.map(tokenHintText).join("; ")}.`,
      "A picked token is exactly that chain and address: use it as given, never look its symbol up again. Before acting on an unverified token, say it is unverified; a lookalike copies a known ticker, so warn that it may not be the token the user means.",
    );
  }
  lines.push(
    "Agent selections guide relevant delegation, not unrelated work. Authorization and compatibility checks still apply. If a selected agent fails, report the failure and any verified partial results; offer alternatives without silently substituting another agent.",
    HINTS_END,
  );
  return `${text.trimEnd()}\n\n${lines.join("\n")}`;
}

const TOKENS_PREFIX = "Tokens picked: ";

/** `SHIB = eip155:8453/0x9ded… (listed, unverified, lookalike)`. */
function tokenHintText(hint: CapabilityHint): string {
  const tier = hint.tier ?? "market";
  const notes = [
    tier,
    ...(tier === "verified" ? [] : ["unverified"]),
    ...(hint.lookalike ? ["lookalike"] : []),
  ];
  return `${hint.label || "?"} = ${hint.id} (${notes.join(", ")})`;
}

/** The tokens a hint block's "Tokens picked" line names. */
function tokenHints(lines: readonly string[]): CapabilityHint[] {
  const line = lines.find((candidate) => candidate.startsWith(TOKENS_PREFIX));
  if (!line?.endsWith(".")) return [];
  return line
    .slice(TOKENS_PREFIX.length, -1)
    .split("; ")
    .flatMap((entry) => {
      const match = entry.match(/^(\S+) = (\S+) \(([^)]*)\)$/u);
      if (!match) return [];
      const notes = match[3]!.split(", ");
      const hint = parseHint({
        kind: "token",
        id: match[2],
        label: match[1] === "?" ? undefined : match[1],
        tier: notes[0],
        lookalike: notes.includes("lookalike"),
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
  return [
    ...HINT_LINES.flatMap(([kind, prefix]) => {
      const line = lines.find((candidate) => candidate.startsWith(prefix));
      if (!line?.endsWith(".")) return [];
      return line
        .slice(prefix.length, -1)
        .split(", ")
        .filter((id) => SAFE_ID.test(id))
        .slice(0, 16)
        .map((id) => ({ kind, id }));
    }),
    ...tokenHints(lines),
  ].slice(0, 16);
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
  tier?: TokenTier;
  lookalike?: boolean;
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
      ({ kind, id, label, agentName, walletIds, tier, lookalike }) =>
        (kind === "wallet" && walletIds?.length ? walletIds : [id]).map(
          (hintId) => ({
            kind,
            id: hintId,
            ...((kind === "agent" || kind === "wallet" || kind === "token") &&
            label
              ? { label }
              : {}),
            ...(kind === "agent" && agentName ? { agentName } : {}),
            ...(kind === "token"
              ? { tier: tier ?? "market", ...(lookalike ? { lookalike } : {}) }
              : {}),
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
