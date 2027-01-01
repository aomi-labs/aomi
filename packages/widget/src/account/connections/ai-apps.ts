import type { AomiConnectionKind } from "@aomi-labs/client";

/**
 * Every AI app Aomi can be added to, and how. Settings › Connections and the
 * guest drawer both read it, so a name, an address or a step changes once.
 */

const MCP_ORIGINS: Record<string, string> = {
  "https://aomi.chat": "https://mcp.aomi.dev",
  "https://staging.aomi.chat": "https://mcp-staging.aomi.dev",
  "https://rc.aomi.chat": "https://mcp-rc.aomi.dev",
};

/** This environment's MCP server. A local host serves its own. */
export const mcpAddress = (origin = window.location.origin) =>
  new URL(MCP_ORIGINS[origin] ?? "/v1/mcp", origin).href;

/** The address is the same everywhere: the skill picks its own API. */
export const SKILL_URL = "https://aomi.dev/skill.md";

export type AppSetup = {
  text: string;
  /** Shown in full and copied, in pieces that stay whole when it wraps. */
  code?: readonly string[];
  /** Copied by the main action without being shown. */
  copy?: string;
  /** Opened by the main action. */
  href?: string;
  action: string;
  /** What the main action says once it is done. */
  done?: string;
  steps: readonly string[];
  /** A small line under the first step. */
  note?: string;
};

export type AiApp = {
  name: string;
  /** Where its skill prompt goes, and only for apps that can follow one: they
   * can read a page and send requests. */
  skill?: string;
  mcp: (address: string) => AppSetup;
  /** The line Settings shows for it. */
  instructions?: string;
};

const ONCE = "Connect once. Sign in to use your account and wallets.";
const MAY_ASK = "It may ask before it goes online. Allow it.";
const terminal = (code: readonly string[]): AppSetup => ({
  text: ONCE,
  code,
  action: "Copy command",
  done: "Command copied",
  steps: ["Paste it in your terminal, then sign in to Aomi."],
});

export const AI_APPS = {
  claude: {
    name: "Claude",
    instructions:
      "In Customize → Connectors, choose Add → Custom → Web. Name it Aomi and paste the server URL.",
    mcp: (address) => ({
      text: ONCE,
      href: `https://claude.ai/customize/connectors?${new URLSearchParams({
        modal: "add-custom-connector",
        connectorName: "Aomi",
        connectorUrl: address,
      })}`,
      action: "Add to Claude",
      steps: [
        "Claude opens with Aomi filled in. Add it.",
        "Choose Connect and sign in to Aomi.",
      ],
      note: "Free plans hold one custom connector.",
    }),
  },
  "claude-code": {
    name: "Claude Code",
    skill: `Paste it into Claude Code. ${MAY_ASK}`,
    mcp: (address) =>
      terminal([
        "claude mcp add --transport http",
        `--scope user aomi ${address}`,
        "&& claude mcp login aomi",
      ]),
  },
  chatgpt: {
    name: "ChatGPT",
    instructions:
      "In ChatGPT settings, add a custom MCP server. Paste the URL and select OAuth. For a managed app, ask an admin to approve Aomi or refresh outdated tools.",
    mcp: (address) => ({
      text: "Needs a Business, Enterprise or Edu plan. On a personal plan, use Codex.",
      copy: address,
      href: "https://chatgpt.com/plugins",
      action: "Copy address and open ChatGPT",
      done: "Address copied",
      steps: [
        "Select plus, then Add custom MCP server.",
        "Name it Aomi and paste the Server URL.",
        "Accept the notice, then choose Create.",
        "Install it, sign in, then pick Aomi with @.",
      ],
    }),
  },
  codex: {
    name: "Codex",
    skill: "Paste it into Codex. Codex asks before it goes online. Allow it.",
    mcp: (address) => terminal(["codex mcp add aomi", `--url ${address}`]),
  },
  cursor: {
    name: "Cursor",
    skill: `Paste it into Cursor. ${MAY_ASK}`,
    mcp: (address) => ({
      text: ONCE,
      href: `cursor://anysphere.cursor-deeplink/mcp/install?${new URLSearchParams(
        { name: "aomi", config: btoa(JSON.stringify({ url: address })) },
      )}`,
      action: "Add to Cursor",
      done: "Opening Cursor",
      steps: [
        "Confirm the install when Cursor asks.",
        "Sign in to Aomi when asked.",
      ],
      note: "Cursor is now called Grok Build. The link opens the same app.",
    }),
  },
  grok: {
    name: "Grok",
    mcp: (address) => ({
      text: ONCE,
      copy: address,
      href: "https://grok.com/connectors",
      action: "Copy address and open Grok",
      done: "Address copied",
      steps: [
        "Choose New Connector, then Custom.",
        "Paste the address as the MCP server URL.",
        "Sign in to Aomi.",
      ],
    }),
  },
  hermes: {
    name: "Hermes",
    skill: "Paste it into Hermes.",
    // Adding it only lists the tools, which Aomi shows without a token, so
    // Hermes signs in with a command of its own.
    mcp: (address) => ({
      ...terminal([
        "hermes mcp add aomi",
        `--url ${address}`,
        "--auth oauth",
        "&& hermes mcp login aomi",
      ]),
      steps: [
        "Paste it in your terminal and keep the Aomi tools on.",
        "Sign in to Aomi.",
        "Start a new Hermes session.",
      ],
      // Hermes 0.19.0, the newest on PyPI, adds Aomi but can't finish its
      // sign-in. The official installer's build can.
      note: "If sign-in fails, reinstall Hermes from hermesagent.com.",
    }),
  },
  other: {
    name: "Another agent",
    skill: `Paste it into your agent. ${MAY_ASK}`,
    mcp: (address) => ({
      text: ONCE,
      code: [address],
      action: "Copy address",
      done: "Address copied",
      steps: [
        "Add it to your agent as a remote MCP server, then sign in to Aomi.",
      ],
    }),
  },
} satisfies Record<string, AiApp>;

export type AiAppId = keyof typeof AI_APPS;

export const aiApp = (id: AiAppId): AiApp => AI_APPS[id];

/** The drawer's list: one row per company, and its apps. */
export const COMPANIES: readonly { name: string; apps: readonly AiAppId[] }[] =
  [
    { name: "Claude", apps: ["claude", "claude-code"] },
    { name: "ChatGPT", apps: ["chatgpt", "codex"] },
    { name: "Cursor", apps: ["cursor"] },
    { name: "Grok", apps: ["grok"] },
    { name: "Hermes", apps: ["hermes"] },
    { name: "Another agent", apps: ["other"] },
  ];

/** The same apps as Settings lists them. */
export const AI_CLIENTS: readonly {
  name: string;
  kind: AomiConnectionKind;
  description?: string;
  instructions?: string;
}[] = [
  ...(["chatgpt", "claude", "codex", "cursor"] as const).map((id) => {
    const { name, instructions } = aiApp(id);
    return { name, kind: "ai" as const, instructions };
  }),
  {
    name: "Other MCP client",
    kind: "ai",
    description: "Any agent that speaks MCP",
  },
];
