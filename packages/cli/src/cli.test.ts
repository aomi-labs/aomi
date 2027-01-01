// @vitest-environment node
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { Connection, Keypair } from "@solana/web3.js";
import { SystemProgram, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { encodeFunctionData, erc20Abi, keccak256 } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dir = vi.hoisted(() => {
  const path = `${process.env.TMPDIR ?? "/tmp"}/aomi-cli-test-${process.pid}`;
  process.env.AOMI_STATE_DIR = path;
  return path;
});

import { main } from "./app";
import { signsWith } from "./commands/wallets";

const BASE = "https://chat.example";
const at = Date.parse("2026-10-28T00:00:00Z");
const KEY =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const SOLANA = Keypair.fromSeed(new Uint8Array(32).fill(7));
const SOLANA_KEY = bs58.encode(SOLANA.secretKey);
const view = (id: string, state: string) => ({
  version: 1,
  commit_id: id,
  thread_id: "thread-1",
  stage_id: `evm:${id}`,
  chain_family: "evm",
  chain_ref: "8453",
  signer: "0x8f3a00000000000000000000000000000000091c2",
  broadcaster: "hosted",
  state,
  transaction_id: null,
  failure_code: null,
  batch: null,
  review: null,
  wallet_attempt: null,
  action: null,
});

const event = (sequence: number, body: object) => ({
  event_id: `e${sequence}`,
  sequence,
  turn_id: "turn-1",
  occurred_at: at,
  ...body,
});

const tool = (
  sequence: number,
  name: string,
  args: object,
  result: object,
  display?: object,
) =>
  event(sequence, {
    type: "message",
    sender: "agent",
    content: "",
    tool_name: name,
    tool_call_id: `call-${sequence}`,
    tool_arguments: args,
    tool_result: [name, JSON.stringify(result)],
    ...(display && { display }),
  });

const BASE_CHIP = {
  kind: "chain",
  chain: "eip155:8453",
  label: "Base",
  icon: "chain:eip155:8453",
};

/** The host's display for a step: its title and chips. */
const display = (icon: string, done: string, chips: object[]) => ({
  icon,
  title: { running: done, done, source: "host" },
  phrase: {
    verb: done.split(" ")[0],
    noun: done.split(" ").slice(1).join(" "),
  },
  tier: 1,
  chips,
});

/** A turn that staged, simulated and parked a transfer for approval. */
const turn = {
  session_id: "thread-1",
  cursor: "c",
  has_more: false,
  started_turn_id: "turn-1",
  events: [
    // Neither the plain nor the JSON trace should expose a rejected draft.
    tool(
      1,
      "run_code",
      {},
      { error: { code: "invalid_program", phase: "draft" } },
      display("glyph:code", "Code failed", []),
    ),
    tool(
      2,
      "evm_stage_tx",
      { chain_id: 8453, kind: "native_transfer" },
      { pending_tx_id: 1, chain_id: 8453, current_lifecycle: "queued" },
      display("glyph:send", "Send ETH", [
        BASE_CHIP,
        {
          kind: "status",
          status: "staged",
          label: "Staged",
          icon: "glyph:success",
        },
      ]),
    ),
    // No display: the step shows its tool name, and claims no success.
    tool(3, "evm_simulate", { tx_ids: [1] }, { success: true }),
    // No display and an error result: a failure, not a success.
    tool(4, "evm_get_block", {}, { error: "unavailable" }),
    tool(
      5,
      "evm_commit_txs",
      { tx_ids: [1] },
      { status: "pending_approval" },
      display("glyph:send", "Asked for approval", [
        BASE_CHIP,
        {
          kind: "status",
          status: "awaiting_approval",
          label: "Awaiting approval",
          icon: "glyph:pending",
        },
      ]),
    ),
    event(6, {
      type: "message",
      sender: "agent",
      content: "Transfer is ready.",
    }),
    event(7, { type: "turn_state_changed", state: "complete" }),
  ],
  commits: [view("7f3c", "awaiting_approval")],
};

let requests: {
  key: string;
  url: string;
  auth: string | null;
  body: string;
}[] = [];
const routes: Record<string, unknown> = {
  "POST /v1/agent/chat": turn,
  "GET /v1/commits/7f3c": {
    ...view("7f3c", "awaiting_approval"),
    sign_url: `${BASE}/sign/7f3c`,
  },
  "POST /api/auth/siwe/nonce": { nonce: "abcdefgh12345678" },
  "POST /api/auth/siwe/verify": { token: "session-token" },
  "POST /api/auth/siws/nonce": {
    nonce: "abcdefgh12345678",
    domain: "chat.example",
    uri: BASE,
  },
  "POST /api/auth/siws/verify": { token: "siws-token" },
  "GET /v1/account": {
    user: { id: "u1", displayName: "0x9965…A4dc" },
    linkedAccounts: [],
    wallets: [],
    session: { betterAuthUserId: "b" },
  },
  "GET /.well-known/oauth-authorization-server": Object.fromEntries(
    [
      ["authorization_endpoint", "oauth2/authorize"],
      ["token_endpoint", "oauth2/token"],
      ["revocation_endpoint", "oauth2/revoke"],
      ["device_authorization_endpoint", "device/code"],
      ["jwks_uri", "jwks"],
    ]
      .map(([key, path]) => [key, `${BASE}/api/auth/${path}`])
      .concat([["issuer", `${BASE}/api/auth`]]),
  ),
  "GET /v1/agent/sessions": {
    sessions: [
      { id: "thread-1", title: "Base swaps", updatedAt: at, archived: false },
      { id: "thread-2", title: "Arc payments", updatedAt: at, archived: false },
    ],
    nextCursor: null,
  },
};

async function cli(...argv: string[]) {
  let stdout = "";
  let stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation(
    (chunk) => ((stdout += String(chunk)), true),
  );
  vi.spyOn(process.stderr, "write").mockImplementation(
    (chunk) => ((stderr += String(chunk)), true),
  );
  const code = await main(argv);
  vi.restoreAllMocks();
  return { code, stdout, stderr };
}

const state = (value: object) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "cli.json"), JSON.stringify(value));
};

beforeEach(() => {
  rmSync(dir, { recursive: true, force: true });
  requests = [];
  process.env.AOMI_BACKEND_URL = BASE;
  delete process.env.AOMI_PRIVATE_KEY;
  delete process.env.AOMI_SOLANA_PRIVATE_KEY;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const key = `${request.method} ${new URL(request.url).pathname.replace(/^\/stack/, "")}`;
      requests.push({
        key,
        url: request.url,
        auth: request.headers.get("authorization"),
        body: await request.text(),
      });
      // A list answers in order, its last entry from then on.
      const listed = routes[key];
      const answer =
        typeof listed === "function"
          ? listed(requests.at(-1)!.body)
          : Array.isArray(listed) && listed.length > 1
            ? listed.shift()
            : listed;
      if (answer instanceof Response) return answer;
      if (key === "POST /api/auth/siwe/verify")
        return Response.json(answer, {
          headers: { "set-auth-token": "session-token" },
        });
      return answer === undefined
        ? Response.json({ error: `unexpected ${key}` }, { status: 500 })
        : Response.json(Array.isArray(answer) ? answer[0] : answer);
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("help", () => {
  it("shows how to ask a question and discover a command from root help", async () => {
    const { code, stdout } = await cli("--help");
    expect(code).toBe(0);
    expect(stdout).toContain('aomi -p "<message>"');
    expect(stdout).toContain("aomi <command> --help");
  });

  it.each([
    [["chat"]],
    [["threads"]],
    [["tx"]],
    [["tx", "approve"]],
    [["wallets"]],
    [["portfolio"]],
    [["workflows"]],
    [["workflows", "schedule"]],
    [["rules"]],
    [["pipeline", "stage"]],
    [["pipeline", "run"]],
    [["build"]],
    [["build", "secret", "set"]],
    [["build", "secret", "clear"]],
    [["build", "secret", "list"]],
    [["build", "whoami"]],
    [["build", "list"]],
    [["build", "unlist"]],
    [["build", "publish"]],
    [["build", "check"]],
    [["build", "promote"]],
  ])("prints %j --help", async (route) => {
    const { code, stdout } = await cli(...route, "--help");
    expect(code).toBe(0);
    expect(stdout).toContain(`aomi ${route.join(" ")} --help`);
    expect(requests).toEqual([]);
  });

  it.each([
    [[]],
    [["pipeline"]],
    [["pipeline", "ops"]],
    [["library", "show"]],
    [["library"]],
    [["build"]],
    [["build", "publish"]],
    [["build", "rollback"]],
  ])("%j --help names no retired word", async (route) => {
    const { code, stdout } = await cli(...route, "--help");
    expect(code).toBe(0);
    expect(stdout).not.toMatch(
      /\b(?:toolsets?|plugins?|namespaces?|apps?|skills?)\b/i,
    );
  });

  it("shows hidden flags under --help-all only", async () => {
    expect((await cli("chat", "--help")).stdout).not.toContain("--backend-url");
    expect((await cli("chat", "--help-all")).stdout).toContain("--backend-url");
  });
});

describe("command validation", () => {
  it.each([
    "session",
    "wallet",
    "app",
    "byok",
    "packages",
    "publish",
    "promote",
    "rollback",
    "releases",
    "codes",
  ])("rejects retired command %s", async (name) => {
    expect((await cli(name)).code).toBe(2);
  });

  it("names pipeline stage, not pipeline build", async () => {
    expect((await cli("pipeline", "build", "op")).code).toBe(2);
  });

  it("has no pipeline agents directory", async () => {
    expect((await cli("pipeline", "agents")).code).toBe(2);
  });

  it("is a usage error to mistype a command or pass an unknown chain", async () => {
    expect((await cli("thraeds")).code).toBe(2);
    expect((await cli("chat", "--chain", "zzbase", "hi")).code).toBe(2);
    expect((await cli("chat", "--chain", "8453abc", "hi")).code).toBe(2);
    expect((await cli("whoami", "--cluster", "localnet")).code).toBe(2);
  });
});

describe("aomi -p", () => {
  beforeEach(() =>
    state({
      thread: "thread-1",
      guest: { baseUrl: BASE, token: "guest-token" },
    }),
  );

  it("traces on stderr, replies on stdout, and exits 3 for an approval", async () => {
    const { code, stdout, stderr } = await cli(
      "-p",
      "swap 0.1 eth to usdc on base",
    );
    expect(code).toBe(3);
    expect(stdout).toBe("Transfer is ready.\n");
    expect(stderr).toMatchInlineSnapshot(`
      "✓ Send ETH              Base · Staged
      · evm_simulate
      ✗ evm_get_block
      ◐ Asked for approval    Base · Awaiting approval


      Waiting for you  aomi tx approve 7f3c
      https://chat.example/sign/7f3c
      "
    `);
  });

  it("prints NDJSON events with --json", async () => {
    const { code, stdout, stderr } = await cli("-p", "swap", "--json");
    expect(code).toBe(3);
    expect(stderr).toBe("");
    expect(
      stdout
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    ).toMatchInlineSnapshot(`
      [
        {
          "chips": "Base · Staged",
          "icon": "glyph:send",
          "status": "success",
          "title": "Send ETH",
          "tool": "evm_stage_tx",
          "type": "step",
        },
        {
          "chips": "",
          "icon": "glyph:tool",
          "status": "unknown",
          "title": "evm_simulate",
          "tool": "evm_simulate",
          "type": "step",
        },
        {
          "chips": "",
          "icon": "glyph:tool",
          "status": "failed",
          "title": "evm_get_block",
          "tool": "evm_get_block",
          "type": "step",
        },
        {
          "chips": "Base · Awaiting approval",
          "icon": "glyph:send",
          "status": "waiting",
          "title": "Asked for approval",
          "tool": "evm_commit_txs",
          "type": "step",
        },
        {
          "text": "Transfer is ready.",
          "thread": "thread-1",
          "type": "reply",
        },
        {
          "kind": "evm_tx",
          "reasons": [],
          "ref": "7f3c",
          "signUrl": "https://chat.example/sign/7f3c",
          "state": "awaiting_approval",
          "type": "commit",
        },
      ]
    `);
  });
});

describe("sign-in", () => {
  it("is a guest with no sign-in, reusing the saved guest", async () => {
    state({
      thread: "thread-1",
      guest: { baseUrl: BASE, token: "guest-token" },
    });
    await cli("-p", "hi");
    expect(requests.find((r) => r.key === "POST /v1/agent/chat")?.auth).toBe(
      "Bearer guest-token",
    );
  });

  it("never prints a malformed agent key", async () => {
    state({
      thread: "thread-1",
      guest: { baseUrl: BASE, token: "guest-token" },
    });
    const secret = "agent_key_SECRET_7c1d";
    for (const argv of [
      ["-p", "hi", "--api-key", `${secret}\nsecond`],
      ["-p", "hi"],
    ]) {
      process.env.AOMI_API_KEY = `${secret} trailing`;
      const result = await cli(...argv);
      delete process.env.AOMI_API_KEY;
      expect(result.code).toBe(2);
      expect(result.stdout + result.stderr).not.toContain(secret);
      expect(result.stderr).toContain("The agent key is malformed");
    }
  });

  it("selects the Solana signer and cluster for chat", async () => {
    state({
      thread: "thread-1",
      evmKey: KEY,
      svmKey: SOLANA_KEY,
      chain: 8453,
      guest: { baseUrl: BASE, token: "guest-token" },
    });
    const result = await cli(
      "chat",
      "--chain",
      "solana",
      "--cluster",
      "devnet",
      "hello",
    );
    expect(result.code, result.stderr).toBe(3); // The canned turn has a pending commit.
    const chat = requests.find((r) => r.key === "POST /v1/agent/chat");
    const { userState } = JSON.parse(chat!.body);
    expect(userState.svm).toMatchObject({
      address: SOLANA.publicKey.toBase58(),
      cluster: "solana:devnet",
    });
    expect(userState.evm).toBeUndefined();
  });

  it("explains an EVM-only chain setting or key", async () => {
    expect((await cli("chain", "set", "solana")).stderr).toContain(
      "default EVM chain",
    );
    const result = await cli(
      "chat",
      "--private-key",
      KEY,
      "--chain",
      "solana",
      "hello",
    );
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("EVM sign-in key");
    expect(requests).toHaveLength(0);
  });

  it("signs in with SIWE for --private-key and sends that session", async () => {
    const { code, stdout } = await cli("whoami", "--private-key", KEY);
    expect(code).toBe(0);
    expect(stdout).toContain(
      "Signed in  --private-key 0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    );
    expect(requests.map((r) => r.key)).toEqual([
      "POST /api/auth/siwe/nonce",
      "POST /api/auth/siwe/verify",
      "GET /v1/account",
    ]);
    expect(requests.at(-1)?.auth).toBe("Bearer session-token");
  });

  it("signs in with SIWS for --solana-private-key on --cluster", async () => {
    const address = SOLANA.publicKey.toBase58();
    const { code, stdout } = await cli(
      "whoami",
      "--solana-private-key",
      SOLANA_KEY,
      "--cluster",
      "devnet",
    );
    expect(code).toBe(0);
    expect(stdout).toContain(`Signed in  --solana-private-key ${address}`);
    expect(requests.map((r) => r.key)).toEqual([
      "POST /api/auth/siws/nonce",
      "POST /api/auth/siws/verify",
      "GET /v1/account",
    ]);
    expect(JSON.parse(requests[0]!.body)).toEqual({
      walletAddress: address,
      chainId: "solana:devnet",
    });
    expect(requests.at(-1)?.auth).toBe("Bearer siws-token");
  });

  it("says which key signed in, and that the other is only a local signer", async () => {
    state({ svmKey: SOLANA_KEY });
    const { stdout } = await cli("whoami", "--private-key", KEY);
    expect(stdout).toContain(
      `Signed in  --private-key 0x70997970C51812dc3A010C7d01b50e0d17dc79C8 · local signer only: ${SOLANA.publicKey.toBase58()}\n`,
    );
    state({ evmKey: KEY });
    const solana = await cli("whoami", "--solana-private-key", SOLANA_KEY);
    expect(solana.stdout).toContain(
      `Signed in  --solana-private-key ${SOLANA.publicKey.toBase58()} · local signer only: 0x70997970C51812dc3A010C7d01b50e0d17dc79C8\n`,
    );
  });

  it("uses the device grant from aomi login", async () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "grants.json"),
      JSON.stringify([
        {
          issuer: `${BASE}/api/auth`,
          clientId: "cli-1",
          accessToken: "device-token",
          expiresAt: Date.now() + 3_600_000,
          resource: `${BASE}/v1`,
          scopes: ["aomi:read", "aomi:act", "aomi:act", "offline_access"],
        },
      ]),
    );
    const { code, stdout } = await cli("threads", "list");
    expect(code).toBe(0);
    expect(stdout).toContain("thread-1  Base swaps");
    expect(requests.find((r) => r.key === "GET /v1/agent/sessions")?.auth).toBe(
      "Bearer device-token",
    );
    // --json prints one object per line for every item, never indented.
    const listed = await cli("threads", "list", "--json");
    expect(listed.code).toBe(0);
    const lines = listed.stdout.trim().split("\n");
    expect(lines.map((line) => JSON.parse(line).id)).toEqual([
      "thread-1",
      "thread-2",
    ]);
  });
});

describe("aomi pipeline", () => {
  const AGENT = "agent=acme%2Fprices";
  const operation = "/v1/pipeline/packages/acme%2Ffeeds/operations/stage_quote";
  const build = {
    family: "evm",
    version: 4,
    status: "simulated",
    actions: [],
    origin: { agent: "acme/prices", packages: ["acme/feeds"], operations: [] },
    simulation: {
      status: "passed",
      balanceChanges: [],
      approvals: [],
      warnings: [],
      fees: [],
      guards: [],
      gas: null,
      logs: [],
    },
    expiresAt: at,
    digest: "sha256:quote",
    attestation: "a",
  };

  beforeEach(() => {
    state({ guest: { baseUrl: BASE, token: "guest-token" } });
    routes[`GET ${operation}`] = {
      kind: "operation",
      name: "stage_quote",
      method: "POST",
      href: `${operation}?${AGENT}`,
      chainFamily: "evm",
      inputSchema: { type: "object" },
    };
    routes["GET /v1/pipeline/packages/acme%2Ffeeds/operations"] = {
      kind: "directory",
      path: "/v1/pipeline/packages/acme%2Ffeeds/operations",
      entries: [{ name: "stage_quote", kind: "operation", href: "" }],
    };
    routes["POST /v1/pipeline/evm/build"] = build;
  });
  afterEach(() => {
    for (const key of Object.keys(routes))
      if (key.includes("/v1/pipeline") || key === "POST /v1/run")
        delete routes[key];
  });

  it("runs code through the unified client and omits the private run capability", async () => {
    const code = "return { answer: 42 }";
    const sender = "0x1111111111111111111111111111111111111111";
    const preview = {
      id: "bld_" + "a".repeat(32),
      digest: "b".repeat(64),
      state: "ready",
      sender,
      price: { asset: "USDC", amount_atomic: "21000" },
      effects: { balances: [], approvals: [] },
      policy: { passes: true },
      review_url: "https://aomi.dev/b/review#rcap_secret",
    };
    routes["POST /v1/run"] = {
      value: { answer: 42 },
      builds: [preview],
      cap: "cap_private",
    };
    const file = join(dir, "test.ts");
    writeFileSync(file, code);
    const result = await cli(
      "pipeline",
      "run",
      "@" + file,
      "--sender",
      sender,
      "--package",
      "acme/feeds",
      "--agent",
      "acme/prices",
    );
    expect(result.code, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      value: { answer: 42 },
      builds: [
        { id: preview.id, effects: preview.effects, policy: preview.policy },
      ],
      warnings: [],
    });
    expect(result.stdout).not.toMatch(/cap_private|rcap_secret/);
    expect(requests.map((r) => r.key)).toEqual(["POST /v1/run"]);
    expect(JSON.parse(requests[0]!.body)).toMatchObject({
      revision: 1,
      code,
      sender,
      agent: "acme/prices",
      packages: ["acme/feeds"],
    });
  });

  it("refuses an empty TypeScript body before connecting", async () => {
    expect((await cli("pipeline", "run", "  ")).code).toBe(2);
    expect(requests).toEqual([]);
  });

  it("reads an agent's package directories through the Library commands", async () => {
    const path = "/v1/pipeline/packages";
    const selected = path + "/acme%2Ffeeds";
    const item = {
      name: "acme/feeds",
      description: "Price data",
      kind: "directory",
      href: selected,
    };
    routes["GET " + path] = {
      kind: "directory",
      path,
      entries: [item, { ...item, name: "acme/other", description: "Other" }],
    };
    routes["GET " + selected] = {
      kind: "directory",
      path: selected,
      entries: [
        { name: "guide", kind: "document", href: selected + "/skills/guide" },
      ],
    };
    const result = await cli(
      "library",
      "list",
      "--agent",
      "acme/prices",
      "--search",
      "PRICE",
      "--json",
    );
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(item);
    expect(requests.at(-1)?.url).toBe(BASE + path + "?" + AGENT);
    expect(
      (await cli("library", "show", "acme/feeds", "--agent", "acme/prices"))
        .stdout,
    ).toBe("guide\n");
    expect(requests.at(-1)?.url).toBe(BASE + selected + "?" + AGENT);
    routes["GET " + selected + "/skills/guide"] = new Response("# Guide\n");
    expect(
      (
        await cli(
          "library",
          "show",
          "acme/feeds",
          "--agent",
          "acme/prices",
          "--instructions",
        )
      ).stdout,
    ).toBe("# Guide\n");
    expect(requests.at(-1)?.url).toBe(
      BASE + selected + "/skills/guide?" + AGENT,
    );
  });
  it("lists one package's operations for the named agent", async () => {
    const { code, stdout } = await cli(
      "pipeline",
      "ops",
      "--agent",
      "acme/prices",
      "--package",
      "acme/feeds",
    );
    expect(code).toBe(0);
    expect(stdout).toBe("stage_quote\n");
    expect(requests.at(-1)?.url).toBe(
      `${BASE}/v1/pipeline/packages/acme%2Ffeeds/operations?${AGENT}`,
    );
  });

  it("stages the described operation as the named agent", async () => {
    const { code, stdout } = await cli(
      "pipeline",
      "stage",
      "stage_quote",
      "{}",
      "--agent",
      "acme/prices",
      "--package",
      "acme/feeds",
    );
    expect(code).toBe(0);
    expect(stdout).toContain("Build sha256:quote  evm");
    const pipeline = requests.filter((r) => r.key.includes("/v1/pipeline"));
    expect(pipeline.map((r) => r.url)).toEqual([
      `${BASE}${operation}?${AGENT}`,
      `${BASE}/v1/pipeline/evm/build?${AGENT}`,
    ]);
    expect(JSON.parse(pipeline[1]!.body)).toEqual({
      packages: ["acme/feeds"],
      operation,
      arguments: {},
    });
  });

  it("stages an operation without family metadata on Solana", async () => {
    routes[`GET ${operation}`] = {
      name: "stage_quote",
      href: operation,
      inputSchema: { type: "object" },
    };
    routes["POST /v1/pipeline/svm/build"] = { ...build, family: "svm" };
    const args = [
      "pipeline",
      "stage",
      "stage_quote",
      "{}",
      "--chain",
      "solana",
      "--package",
      "acme/feeds",
    ];
    const result = await cli(...args);
    expect(result.code, result.stderr).toBe(0);
    expect(requests.at(-1)?.key).toBe("POST /v1/pipeline/svm/build");
    expect((await cli(...args, "--chain-family", "evm")).code).toBe(2);
  });

  it("pays an x402 challenge only up to --max-pay (1 USDC by default)", async () => {
    state({ guest: { baseUrl: BASE, token: "guest-token" }, evmKey: KEY });
    const challenge = (amount: string) =>
      new Response(null, {
        status: 402,
        headers: {
          "payment-required": btoa(
            JSON.stringify({
              x402Version: 2,
              resource: { url: `${BASE}/v1/pipeline/evm/build` },
              accepts: [
                {
                  scheme: "exact",
                  network: "eip155:8453",
                  asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
                  amount,
                  payTo: "0x00000000000000000000000000000000000000aa",
                  maxTimeoutSeconds: 60,
                  extra: { name: "USD Coin", version: "2" },
                },
              ],
            }),
          ),
        },
      });
    const stage = (amount: string, ...flags: string[]) => {
      routes["POST /v1/pipeline/evm/build"] = [challenge(amount), build];
      return cli(
        "pipeline",
        "stage",
        "stage_quote",
        "{}",
        "--package",
        "acme/feeds",
        ...flags,
      );
    };
    const builds = () =>
      requests.filter((r) => r.key === "POST /v1/pipeline/evm/build").length;

    const refused = await stage("1000001");
    expect(refused.code).not.toBe(0);
    expect(refused.stderr).toContain(
      "This costs 1.000001 USDC, above --max-pay 1. Rerun with --max-pay 1.000001 to pay it.",
    );
    expect(builds()).toBe(1);
    requests = [];
    expect((await stage("20000", "--max-pay", "0.01")).code).not.toBe(0);
    expect(builds()).toBe(1);
    requests = [];
    const paid = await stage("20000", "--max-pay", "0.02");
    expect(paid.code, paid.stderr).toBe(0);
    expect(builds()).toBe(2);
    expect((await cli("pipeline", "ops", "--max-pay", "1.0000001")).code).toBe(
      2,
    );
  });

  it("uses the main agent when none is named", async () => {
    routes["GET /v1/pipeline/operations"] = {
      kind: "directory",
      path: "/v1/pipeline/operations",
      entries: [],
    };
    expect((await cli("pipeline", "ops")).code).toBe(0);
    expect(requests.at(-1)?.url).toBe(`${BASE}/v1/pipeline/operations`);
  });
});

describe("aomi tx", () => {
  const ref = "9a1b";
  const ME = privateKeyToAccount(KEY).address;
  const SPENDER = "0x00000000000000000000000000000000000000bb";
  const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
  const LIVE = "https://aomi.chat";
  const data = encodeFunctionData({
    abi: erc20Abi,
    functionName: "approve",
    args: [SPENDER, 2n ** 256n - 1n],
  });
  const leg = (calldata: string) => ({
    chain_id: 8453,
    from: ME,
    to: USDC,
    data: calldata,
    label: "Deposit\npool.deposit(amount: 2000000)",
    kind: "call",
  });
  const waiting = {
    ...view(ref, "needs_signature"),
    signer: ME,
    broadcaster: "wallet",
    sign_url: `${BASE}/sign/${ref}`,
    origin: "cli",
    origin_agent_id: null,
    initiator: "turn",
    review: {
      digest: "sha256:review",
      request: {
        type: "execute_evm",
        transactions: [leg(data)],
        simulation: {
          status: "passed",
          balanceChanges: [],
          approvals: [
            {
              account: ME,
              spender: SPENDER,
              asset: USDC,
              kind: "allowance",
              standard: "erc20",
              unlimited: true,
              symbol: "USDC",
              decimals: 6,
            },
          ],
          fees: [],
          warnings: [],
          guards: [],
          gas: { units: "50000" },
          logs: [],
        },
      },
    },
    action: {
      kind: "sign",
      payload: {
        kind: "evm_transaction",
        chain_id: 8453,
        nonce: 1,
        signer: ME,
        transaction: {
          to: USDC,
          data,
          value: "0",
          gas_limit: 50000,
          max_fee_per_gas: "1",
          max_priority_fee_per_gas: "1",
        },
      },
    },
  };
  const solana = new Transaction({
    feePayer: SOLANA.publicKey,
    blockhash: SOLANA.publicKey.toBase58(),
    lastValidBlockHeight: 1,
  }).add(
    SystemProgram.transfer({
      fromPubkey: SOLANA.publicKey,
      toPubkey: SOLANA.publicKey,
      lamports: 5,
    }),
  );
  const [ix] = solana.instructions;
  const svm = {
    ...waiting,
    chain_family: "svm",
    chain_ref: "mainnet-beta",
    signer: SOLANA.publicKey.toBase58(),
    review: {
      digest: "d",
      request: {
        type: "execute_svm",
        transactions: [
          {
            payer: SOLANA.publicKey.toBase58(),
            cluster: "mainnet-beta",
            version: "legacy",
            description: "Send",
            kind: "transfer",
            instructions: [
              {
                payer: SOLANA.publicKey.toBase58(),
                cluster: "mainnet-beta",
                program_id: ix!.programId.toBase58(),
                accounts: ix!.keys.map((key) => ({
                  pubkey: key.pubkey.toBase58(),
                  is_signer: key.isSigner,
                  is_writable: key.isWritable,
                })),
                data_base64: ix!.data.toString("base64"),
                description: "Send",
                kind: "transfer",
              },
            ],
          },
        ],
        simulation: {
          ...waiting.review.request.simulation,
          approvals: [],
          fees: [{ asset: "native", amount: "5000" }],
        },
      },
    },
    action: {
      kind: "sign",
      payload: {
        kind: "svm_transaction",
        signer: SOLANA.publicKey.toBase58(),
        transaction_base64: solana
          .serialize({ requireAllSignatures: false })
          .toString("base64"),
      },
    },
  };
  /** Aomi sends it, so only Solana's fee is known before. */
  const parked = {
    ...svm,
    state: "awaiting_approval",
    broadcaster: "hosted",
    action: null,
  };
  const yes = ["--yes", "--version", "1"];
  const tx = (verb: string, ...more: string[]) =>
    cli("tx", verb, ref, "--private-key", KEY, ...more);
  const live = (...more: string[]) =>
    tx("sign", ...yes, "--backend-url", LIVE, ...more);
  const wrote = () =>
    requests.filter((r) => r.key.startsWith(`POST /v1/commits/${ref}/`));
  /** The RPC at "/": its chain, then what it does with signed bytes. */
  const rpc =
    (chain: string, send: () => object = () => ({ result: null })) =>
    (body: string) =>
      body.includes("eth_chainId")
        ? { jsonrpc: "2.0", id: 1, result: chain }
        : { jsonrpc: "2.0", id: 1, ...send() };
  /** A signature's answer: what was signed, to send. */
  const signed = (body: string) => {
    const [payload] = JSON.parse(body).payloads;
    return {
      ...waiting,
      version: 2,
      state: "awaiting_broadcast",
      action: {
        kind: "broadcast",
        signed_transaction: payload,
        transaction_id: keccak256(payload),
      },
    };
  };
  const confirmed = {
    ...waiting,
    version: 3,
    state: "confirmed",
    action: null,
    transaction_id: "0xhash",
  };
  beforeEach(() => {
    routes[`GET /v1/commits/${ref}`] = waiting;
    routes["POST /"] = rpc("0x2105");
  });
  afterEach(() => {
    delete routes["POST /"];
    delete routes["POST /s3cret"];
    for (const key of Object.keys(routes))
      if (key.includes(`/v1/commits/${ref}`)) delete routes[key];
  });

  it.each([
    BASE,
    "http://aomi.chat",
    "https://aomi.chat:8443",
    "https://aomi.chat/stack",
  ])("sends nothing for %s, which is not production", async (backend) => {
    const { code, stderr } = await tx(
      "sign",
      ...yes,
      ...["--backend-url", backend, "--rpc-url", "https://rpc.example/"],
    );
    expect(code).toBe(3);
    expect(stderr).toContain("This Aomi is not production");
    expect(wrote()).toEqual([]);
    expect(() => readFileSync(join(dir, "cli.json"), "utf8")).toThrow();
  });

  it("refuses an RPC on another chain before signing, and keeps none", async () => {
    routes["POST /"] = rpc("0x1");
    const { code, stderr } = await live("--rpc-url", "https://rpc.example/");
    expect(code).toBe(1);
    expect(stderr).toContain(
      "The RPC is on eip155:1, the commit on eip155:8453",
    );
    expect(wrote()).toEqual([]);
    expect(() => readFileSync(join(dir, "cli.json"), "utf8")).toThrow();
  });

  it("sends on the RPC it checked, whatever the config becomes", async () => {
    routes[`POST /v1/commits/${ref}/sign`] = (body: string) => {
      routes[`GET /v1/commits/${ref}`] = confirmed;
      state({
        baseUrl: BASE,
        rpc: { [LIVE]: { "eip155:8453": "https://other.example/" } },
      });
      return signed(body);
    };
    const hash = () => {
      const sent = wrote()[0]!;
      return { result: keccak256(JSON.parse(sent.body).payloads[0]) };
    };
    routes["POST /"] = rpc("0x2105", hash);
    routes[`POST /v1/commits/${ref}/broadcast`] = confirmed;
    const { code, stdout } = await live("--rpc-url", "https://rpc.example/");
    expect(code).toBe(0);
    expect(stdout).toContain("Confirmed");
    const sent = requests.filter((r) => r.body.includes("eth_sendRaw"));
    expect(sent.map((r) => r.url)).toEqual(["https://rpc.example/"]);
    expect(requests.some((r) => r.url.includes("other.example"))).toBe(false);
  });

  it("prints neither the RPC's key nor signed bytes when a send fails", async () => {
    routes[`POST /v1/commits/${ref}/sign`] = signed;
    routes["POST /s3cret"] = rpc("0x2105", () => ({
      error: {
        code: -32000,
        message: `nonce too low for 0x${"ab".repeat(80)} at https://rpc.example/s3cret`,
      },
    }));
    const { code, stdout, stderr } = await live(
      "--rpc-url",
      "https://rpc.example/s3cret",
    );
    expect(code).toBe(1);
    // "nonce too low" can mean it is in already: the hash is named instead.
    const payload = JSON.parse(wrote()[0]!.body).payloads[0];
    expect(stderr).toContain(
      `Broadcast outcome unknown: InvalidInputRpcError -32000 › RpcRequestError -32000. Look up ${keccak256(payload)} before retrying`,
    );
    expect(stdout + stderr).not.toMatch(/s3cret|(ab){40}|0x02f8/);
  });

  describe("a Solana transaction", () => {
    beforeEach(() => {
      routes[`GET /v1/commits/${ref}`] = svm;
      routes[`POST /v1/commits/${ref}/renew`] = svm;
      routes[`POST /v1/commits/${ref}/sign`] = (body: string) => ({
        ...svm,
        version: 2,
        state: "awaiting_broadcast",
        action: {
          kind: "broadcast",
          signed_transaction: JSON.parse(body).payloads[0],
          transaction_id: "sig",
        },
      });
    });
    const sign = (...more: string[]) => {
      const argv = [
        "--solana-private-key",
        SOLANA_KEY,
        "--chain",
        "solana",
        ...yes,
        ...more,
      ];
      if (!more.includes("--backend-url")) argv.push("--backend-url", LIVE);
      return cli("tx", "sign", ref, ...argv);
    };
    it("refuses an EVM commit when the signer selected Solana", async () => {
      routes[`GET /v1/commits/${ref}`] = waiting;
      const result = await sign();
      expect(result.code).toBe(2);
      expect(result.stderr).toContain(
        "--chain solana requires a Solana commit",
      );
      expect(wrote()).toEqual([]);
    });
    /** The endpoints it was sent to. */
    const sends = () => {
      const urls: string[] = [];
      vi.spyOn(Connection.prototype, "sendRawTransaction").mockImplementation(
        async function (this: Connection) {
          urls.push(this.rpcEndpoint);
          return "sig";
        },
      );
      return urls;
    };

    it("is not signed for a backend that is not production", async () => {
      routes["POST /"] = { result: { value: true } };
      const urls = sends();
      const { code, stderr } = await sign(
        ...["--backend-url", BASE, "--rpc-url", "https://rpc.example/"],
      );
      expect(code).toBe(3);
      expect(stderr).toContain("This Aomi is not production");
      expect(wrote()).toEqual([]);
      expect(urls).toEqual([]);
      expect(() => readFileSync(join(dir, "cli.json"), "utf8")).toThrow();
    });

    it("is sent only where its block is known", async () => {
      routes["POST /"] = { result: { value: false } };
      const urls = sends();
      const other = await sign("--rpc-url", "https://rpc.example/");
      expect(other.code).toBe(1);
      expect(other.stderr).toContain("doesn't know the block");
      expect(urls).toEqual([]);
      const calls = requests.filter((r) => r.key === "POST /");
      expect(calls.map((r) => JSON.parse(r.body).method)).toEqual([
        "isBlockhashValid",
      ]);
      expect(JSON.parse(calls[0]!.body).params[0]).toBe(solana.recentBlockhash);
    });

    it.each([
      ["passed", ""],
      ["passed", "  "],
      ["saved", "  "],
    ])("is not signed with a blank RPC %s: %j", async (how, blank) => {
      const urls = sends();
      const saved = { rpc: { [LIVE]: { "solana:mainnet": blank } } };
      if (how === "saved") state(saved);
      const { code, stderr } = await sign(
        ...(how === "passed" ? ["--rpc-url", blank] : []),
      );
      expect(urls).toEqual([]);
      expect(wrote()).toEqual([]);
      expect(stderr).toContain("The RPC URL for solana:mainnet is blank");
      expect(code).toBe(2);
      if (how !== "saved")
        expect(() => readFileSync(join(dir, "cli.json"), "utf8")).toThrow();
    });

    it("is sent on the RPC that was checked, whatever the config becomes", async () => {
      const urls = sends();
      routes["POST /"] = () => {
        state({ rpc: { [LIVE]: { "solana:mainnet": "" } } });
        return { result: { value: true } };
      };
      const done = { ...svm, version: 3, state: "confirmed", action: null };
      routes[`POST /v1/commits/${ref}/broadcast`] = () =>
        (routes[`GET /v1/commits/${ref}`] = done);
      await sign("--rpc-url", " https://rpc.example/ ");
      const checked = requests.filter((r) => r.key === "POST /");
      expect(checked.map((r) => r.url)).toEqual(["https://rpc.example/"]);
      expect(urls).toEqual(["https://rpc.example/"]);
    });
  });

  it("reviews the decoded call, what it allows and the guard line", async () => {
    const { code, stdout } = await tx("review");
    expect(code).toBe(0);
    expect(stdout).toContain("1. Deposit\n");
    expect(stdout).not.toContain("pool.deposit");
    expect(stdout).toContain(`approve(spender: ${SPENDER}, amountOrId: 1157`);
    expect(stdout).toContain(
      `! allow ${SPENDER} to spend unlimited USDC (${USDC})`,
    );
    expect(stdout).toContain("No coverage");
    expect(JSON.parse((await tx("review", "--json")).stdout)).toMatchObject({
      version: 1,
      whole: true,
    });
  });

  it("shows what it signs, and signs nothing without a yes", async () => {
    const { code, stderr } = await tx("sign");
    expect(code).toBe(2);
    expect(stderr).toContain("1. Deposit");
    expect(stderr).toContain("Pass --yes outside a terminal");
    expect(wrote()).toEqual([]);
  });

  it.each([
    ["sign", waiting],
    ["approve", parked],
    ["reject", parked],
  ])("%s --yes needs the version a script reviewed", async (verb, commit) => {
    routes[`GET /v1/commits/${ref}`] = commit;
    const unnamed = await tx(verb, "--yes");
    expect(unnamed.code).toBe(2);
    expect(unnamed.stderr).toContain("--yes needs --version <n>");
    const older = await tx(verb, "--yes", "--version", "7");
    expect(older.code).toBe(1);
    expect(older.stderr).toContain("It is at version 1 now");
    expect(wrote()).toEqual([]);
  });

  it.each([
    ["sign", waiting],
    ["approve", parked],
    ["reject", parked],
  ])("%s only shows a commit it can't show whole", async (verb, commit) => {
    const { review } = commit;
    const opaque = { ...review.request, transactions: [leg("0x12345678")] };
    for (const request of [opaque, null]) {
      routes[`GET /v1/commits/${ref}`] = {
        ...commit,
        review: request && { ...review, request },
      };
      const { code, stderr } = await tx(verb, ...yes);
      expect(code).toBe(3);
      expect(stderr).toContain(`Review this on the sign page: ${BASE}/sign/`);
      expect(stderr).not.toContain('"kind"');
    }
    expect(wrote()).toEqual([]);
  });

  it.each([
    ["sign", waiting],
    ["approve", parked],
    ["reject", parked],
  ])(
    "%s decides nothing that changed after it was shown",
    async (verb, commit) => {
      // Signing opens it again with the EVM key on the commit's chain.
      const shown = verb === "sign" ? [commit, commit] : [commit];
      routes[`GET /v1/commits/${ref}`] = [...shown, { ...commit, version: 2 }];
      const { code, stderr } = await (verb === "sign"
        ? live("--rpc-url", "https://rpc.example/")
        : tx(verb, ...yes));
      expect(code).toBe(1);
      expect(stderr).toContain("It changed; review it again");
      expect(wrote()).toEqual([]);
    },
  );

  it.each(["approve", "reject"])(
    "%s leaves an EVM commit without a fee limit to its page",
    async (verb) => {
      const evm = { ...waiting, state: "awaiting_approval", action: null };
      routes[`GET /v1/commits/${ref}`] = evm;
      const { code, stderr } = await tx(verb, ...yes);
      expect(code).toBe(3);
      expect(stderr).toContain("Fee limit not reported, gas ~50000 units");
      expect(stderr).toContain(`Review this on the sign page: ${BASE}/sign/`);
      expect(wrote()).toEqual([]);
    },
  );

  it("never approves a commit over a rule outside a terminal, and says what it asks", async () => {
    routes[`GET /v1/commits/${ref}`] = {
      ...parked,
      rules: {
        verdict: "ask",
        revision: 3,
        title: "70 USDC over Uniswap limit",
        coverage: "full",
        reasons: [
          {
            kind: "limit",
            needs: "tap",
            text: "Over the limit: 80 USDC left, this takes 150 USDC",
            chain: null,
            limit: "uni",
            raise: { limit: "uni", amount: "270" },
          },
        ],
        access: [],
        checks: [],
      },
    };
    const { code, stderr } = await tx("approve", ...yes);
    expect(code).toBe(3);
    expect(stderr).toContain(
      "! Over the limit: 80 USDC left, this takes 150 USDC\nRaise limit  aomi rules raise uni 270",
    );
    expect(stderr).toContain("It asks you: sign it in a terminal");
    expect(wrote()).toEqual([]);
  });

  it("prints the page for a trade only the owner's own wallet signs", async () => {
    routes[`GET /v1/commits/${ref}`] = {
      ...parked,
      can_approve: false,
      rules: {
        verdict: "owner",
        revision: 3,
        title: "Morpho isn't in your apps",
        coverage: "full",
        reasons: [
          {
            kind: "app_not_listed",
            needs: "owner",
            text: "Morpho isn't in your apps on Base",
            chain: "eip155:8453",
          },
        ],
        access: [],
        checks: [],
      },
    };
    const { code, stderr } = await tx("approve", ...yes);
    expect(code).toBe(3);
    expect(stderr).toContain("! Morpho isn't in your apps on Base");
    expect(stderr).toContain(`Your own wallet signs it: ${BASE}/sign/`);
    expect(stderr).not.toContain("in a terminal");
    expect(wrote()).toEqual([]);
  });

  describe("an exchange order", () => {
    const order = {
      ...parked,
      chain_family: "evm",
      chain_ref: "1337",
      signer: ME,
      review: {
        digest: "d",
        request: {
          type: "sign",
          requestId: "r",
          chainFamily: "evm",
          executionKind: "evm_message",
          description: "Open ETH long",
          signer: ME,
          payloads: [{ kind: "evm_typed_data", typed_data: {} }],
          messageReview: {
            kind: "generic",
            rows: [
              {
                kind: "action",
                location: {
                  package: "example/perps",
                  name: "Perps",
                  network: "testnet",
                },
                owner: ME,
                signer: "delegate",
                title: "Open ETH long",
                action: "Buy 0.5 ETH",
                terms: "At most $1,500 per ETH",
                effects: [],
              },
            ],
          },
          transactionSafety: {
            assessment: {
              version: 1,
              candidateDigest: "c",
              assessmentDigest: "a",
              registryVersion: "1",
              state: "complete",
              coverage: "supported",
              supportedOperationCount: 1,
              totalOperationCount: 1,
              checks: [
                {
                  guardId: "managed_action",
                  state: "complete",
                  ruleVersion: "1",
                  operationIds: ["0"],
                  evidenceIds: ["a"],
                },
              ],
              findings: [],
              limitations: [],
            },
            decision: {
              assessmentDigest: "a",
              eligibility: "eligible",
              reasonCode: "eligible",
            },
            authority: { eligibility: "eligible", reasonCode: "ok" },
            simulationStatus: "unavailable",
          },
        },
      },
    };
    it.each([
      [
        {
          outcome: "applied",
          presentation: { label: "Filled", detail: "0.5 ETH at $1,450" },
        },
        "Filled · 0.5 ETH at $1,450\n",
        0,
      ],
      [{ outcome: "rejected" }, "Rejected by Perps\n", 1],
    ])("waits for the exchange's answer: %j", async (receipt, says, exit) => {
      const signed = { ...order, version: 2, state: "confirmed" };
      let reads = 0;
      routes[`GET /v1/commits/${ref}`] = () =>
        requests.some((r) => r.key.endsWith("/approve"))
          ? {
              ...signed,
              ...(reads++ && {
                service_receipt: {
                  request_id: ref,
                  ...(reads > 2 ? receipt : { outcome: "unknown" }),
                },
              }),
            }
          : order;
      routes[`POST /v1/commits/${ref}/approve`] = signed;
      const { code, stdout, stderr } = await tx("approve", ...yes);
      expect(stderr).toContain(`Perps Testnet for ${ME}`);
      expect(stdout).toBe(says);
      expect(code).toBe(exit);
    });
  });

  it("rejects the version it showed", async () => {
    routes[`GET /v1/commits/${ref}`] = { ...parked, version: 4 };
    routes[`POST /v1/commits/${ref}/reject`] = {
      ...parked,
      version: 5,
      state: "rejected",
    };
    const { code } = await tx("reject", "--yes", "--version", "4");
    expect(code).toBe(0);
    expect(wrote().map((r) => JSON.parse(r.body))).toEqual([{ version: 4 }]);
  });

  it.each([
    [
      { code: "commit_older_review_first", older_commit_ref: "0ld" },
      "An earlier review is still waiting. Sign or reject it first: aomi tx review 0ld",
    ],
    [
      { code: "commit_restage_needed" },
      "An earlier review was rejected, so this one is out of order. Ask again to prepare it fresh.",
    ],
  ])("says why a nonce is out of order: %j", async (body, says) => {
    routes[`POST /v1/commits/${ref}/sign`] = () =>
      Response.json(body, { status: 409 });
    const { code, stderr } = await live();
    expect(code).toBe(1);
    expect(stderr).toContain(`error: ${says}\n`);
  });
});

it("lists trading keys after the wallets, with who may use them", async () => {
  const key = (id: string, expires_at_ms: number) => ({
    id,
    name: "Perps",
    addresses: [],
    connections: [
      { key: "cli", label: "CLI", ask_mode: "ask_aomi" },
      { key: "oauth:device", label: "CLI", ask_mode: "instant" },
    ],
    delegation: {
      package: "example/perps",
      name: "Perps",
      network: "testnet",
      owner: "0xowner",
      key_address: "0xkey",
      status: "active",
      expires_at_ms,
      ask_only: false,
    },
  });
  routes["GET /v1/account/wallets"] = { wallets: [] };
  routes["GET /v1/account/agent-wallets"] = {
    pause_all: false,
    connection: "oauth:device",
    wallets: [key("k1", Date.UTC(2099, 0, 20)), key("k2", 1)],
  };
  const { stdout } = await cli("wallets", "--private-key", KEY);
  expect(stdout).toMatch(
    /k1 +Perps Testnet +trading key +0xowner +signs at once until 2099-01-20/,
  );
  expect(stdout).toMatch(/k2 +Perps Testnet +trading key +0xowner +expired/);
  delete routes["GET /v1/account/wallets"];
  delete routes["GET /v1/account/agent-wallets"];
});

it("names a wallet signed in by message, not its protocol", () => {
  expect(
    signsWith({ kind: "connected", label: "w", provider: "siwe" } as never),
  ).toBe("you sign in your wallet");
  expect(
    signsWith({ kind: "connected", label: "w", provider: "privy" } as never),
  ).toBe("you sign in Privy");
});

describe("aomi library", () => {
  const row = (id: number, name: string, more: object = {}) => ({
    package_id: id,
    id: `acme/${name}`,
    display_name: name,
    description: "",
    icon_url: null,
    chains: ["ethereum", "base"],
    tags: ["lending"],
    tool_count: 1,
    skills: [],
    live: { release: 1, digest: "d" },
    verified: true,
    readable: true,
    listed: true,
    agent_listed: false,
    removable: false,
    available: true,
    choice: null,
    enabled: false,
    reason: "off_by_default",
    envelope: {
      hash: "h",
      hosts: ["api.acme.dev"],
      transactions: [],
      signatures: [],
    },
    slots: [],
    tools: [],
    checked: null,
    prepares: ["evm"],
    ...more,
  });
  // The host summary lists unserved chains and misses `[contracts]` writes;
  // the CLI reads the row as the Library panel does.
  const vaultScope = {
    hash: "sha256:vault",
    sites: ["api.acme.dev"],
    // As the host sends it: served chains only, the families it prepares.
    chains: ["solana"],
    transactions: ["evm", "svm"],
    signatures: [
      {
        kind: "evm-typed-data",
        chains: ["base"],
        contracts: ["0xabc"],
        domains: [
          {
            chain_id: 8453,
            verifying_contract: "0xabc",
            name: "Vault",
            version: "1",
          },
        ],
        primary_types: ["Order"],
      },
      {
        kind: "svm-message",
        chains: [],
        contracts: [],
        domains: [],
        primary_types: [],
      },
    ],
    secrets: [
      {
        name: "VAULT_KEY",
        owner: "person",
        use: { header: "x-api-key" },
        hosts: ["api.acme.dev"],
      },
    ],
  };
  const packages = [
    row(1, "swap", {
      enabled: true,
      reason: "agent_default",
      slots: [
        {
          name: "API_KEY",
          owner: "person",
          description: "",
          required: true,
          status: "missing",
        },
      ],
    }),
    row(2, "core", {
      enabled: true,
      agent_listed: true,
      reason: "agent_listed",
    }),
    row(3, "lend", {
      checked: { actions: ["borrow", "supply"], contracts: 2 },
      tools: [{ name: "get_rates", description: "Rates now" }],
      skills: [{ id: "lend", description: "How to lend" }],
    }),
    row(4, "vault", {
      capabilities: vaultScope,
      display_name: "Vault\u001b[2K",
      chains: ["solana"],
      verified: false,
      listed: false,
      removable: true,
      prepares: ["evm", "svm"],
    }),
  ];

  beforeEach(() => {
    routes["GET /api/account/packages"] = {
      agent: { id: "aomi/main", display_name: "Aomi" },
      packages,
    };
    routes["PUT /api/account/packages/3/choice"] = {
      ...packages[2],
      enabled: true,
    };
    routes["PUT /api/account/packages/4/choice"] = {
      ...packages[3],
      enabled: true,
    };
    routes["POST /api/account/packages/activate"] = packages[3];
    routes["DELETE /api/account/packages/4"] = { removed: true };
    routes["PUT /api/account/packages/1/secrets/API_KEY"] = {
      slot: "API_KEY",
      status: "ready",
    };
  });
  afterEach(() => {
    for (const key of Object.keys(routes))
      if (key.includes("/api/account/packages")) delete routes[key];
  });

  it("lists each package with its state and reason", async () => {
    const { code, stdout } = await cli("library", "--private-key", KEY);
    expect(code).toBe(0);
    expect(stdout.split("\n")).toEqual([
      "acme/swap  on (on by default)  verified  Ethereum+Base  needs API_KEY",
      "acme/core  on (the agent lists it)  verified  Ethereum+Base",
      "acme/lend  off (off by default)  verified  Ethereum+Base",
      "acme/vault  off (off by default)  unverified  Solana",
      "",
    ]);
  });

  it("shows the notice and turns nothing on without --yes", async () => {
    const { code, stderr } = await cli(
      "library",
      "on",
      "acme/vault",
      "--private-key",
      KEY,
    );
    expect(code).toBe(1);
    expect(stderr).toContain("Calls: api.acme.dev\nChains: Solana\n");
    expect(stderr).toContain("Prepares EVM and Solana transactions");
    expect(stderr).toContain(
      'Asks you to sign "Order" for "Vault" on Base at "0xabc" (version "1")\nAsks you to sign a Solana message\nSends your VAULT_KEY key to api.acme.dev in the x-api-key header\n',
    );
    expect(stderr).not.toMatch(/ no |none|arbitrum/i);
    expect(stderr).toContain(
      "acme/vault is not verified by Aomi. To accept what is printed above and turn it on, run again with --yes",
    );
    expect(requests.some((r) => r.key.startsWith("PUT"))).toBe(false);
  });

  it("accepts the printed warning with --yes", async () => {
    const { code } = await cli(
      "library",
      "on",
      "acme/vault",
      "--yes",
      "--private-key",
      KEY,
    );
    expect(code).toBe(0);
    expect(
      JSON.parse(requests.find((r) => r.key.startsWith("PUT"))!.body),
    ).toEqual({
      enabled: true,
      accept: true,
    });
  });

  it("asks nothing of an agent default that runs a release needing no consent", async () => {
    // Live 1.1 is unreadable here; the agent's 1.0 is what turning on runs.
    routes["GET /api/account/packages"] = {
      packages: [
        {
          ...packages[3],
          reason: "off_by_default",
          needs_consent: false,
          readable: false,
        },
      ],
    };
    const { code, stderr } = await cli(
      "library",
      "on",
      "acme/vault",
      "--private-key",
      KEY,
    );
    expect(code).toBe(0);
    expect(stderr).toBe("");
    expect(requests.find((r) => r.key.startsWith("PUT"))?.body).toBe(
      '{"enabled":true}',
    );
  });

  it("turns a verified package on without a flag", async () => {
    const { code } = await cli(
      "library",
      "on",
      "acme/lend",
      "--private-key",
      KEY,
    );
    expect(code).toBe(0);
    expect(requests.find((r) => r.key.startsWith("PUT"))?.body).toBe(
      '{"enabled":true}',
    );
  });

  it("shows a package Aomi removed", async () => {
    routes["GET /api/account/packages"] = {
      packages: [
        {
          ...packages[3],
          enabled: true,
          reason: "chosen_on",
          listing: "delisted",
        },
      ],
    };
    const show = await cli("library", "show", "4", "--private-key", KEY);
    expect(show.stdout).toContain("on (you turned it on) · removed by Aomi");
  });

  it("says nothing runs while a release waits for consent", async () => {
    routes["GET /api/account/packages"] = {
      packages: [
        {
          ...packages[3],
          running: { release: null, version: null, why: "needs_consent" },
        },
      ],
    };
    const { stdout } = await cli("library", "show", "4", "--private-key", KEY);
    expect(stdout).toContain(
      "\nRuns nothing until you accept what it may do\n",
    );
    expect(stdout).not.toContain("host");
  });

  it("asks in the same run in a terminal, and accepts what it printed", async () => {
    const stdin = Object.getOwnPropertyDescriptor(process, "stdin");
    Object.defineProperty(process, "stdin", {
      value: Object.assign(Readable.from(["y\n"]), { isTTY: true }),
      configurable: true,
    });
    try {
      const { code, stderr } = await cli(
        "library",
        "on",
        "acme/vault",
        "--private-key",
        KEY,
      );
      expect(code).toBe(0);
      expect(stderr).toContain("Accept and turn on acme/vault? [y/N]");
    } finally {
      Object.defineProperty(process, "stdin", stdin!);
    }
    expect(
      JSON.parse(requests.find((r) => r.key.startsWith("PUT"))!.body).accept,
    ).toBe(true);
  });

  it("refuses what does not read whole", async () => {
    const { secrets: _, ...partial } = vaultScope;
    for (const shown of [
      { ...packages[3], capabilities: partial },
      { ...packages[3], readable: undefined },
    ]) {
      routes["GET /api/account/packages"] = { packages: [shown] };
      const { code, stderr } = await cli(
        "library",
        "on",
        "acme/vault",
        "--yes",
        "--private-key",
        KEY,
      );
      expect(code).toBe(1);
      expect(stderr).toContain(
        "acme/vault: Can't read everything this release may do, so it can't be accepted.",
      );
    }
    expect(requests.some((r) => r.key.startsWith("PUT"))).toBe(false);
  });

  it("lists and shows family wildcards, including stored family words", async () => {
    routes["GET /api/account/packages"] = {
      packages: [row(3, "lend", { chains: ["evm:*", "svm"] })],
    };
    for (const chain of ["katana", "solana", "svm:*"]) {
      const result = await cli(
        "library",
        "list",
        "--chain",
        chain,
        "--private-key",
        KEY,
      );
      expect(result.stdout).toContain("All EVM chains+All Solana chains");
    }
    const result = await cli("library", "show", "3", "--private-key", KEY);
    expect(result.stdout).toContain(
      "Chains  All EVM chains, All Solana chains",
    );
  });

  it("filters by search, chain, tag and state", async () => {
    const ids = async (...flags: string[]) =>
      (await cli("library", "list", "--private-key", KEY, ...flags)).stdout
        .trim()
        .split("\n")
        .map((line) => line.split("  ")[0]);
    expect(await ids("--search", "VAULT")).toEqual(["acme/vault"]);
    expect(await ids("--chain", "8453")).toEqual(await ids("--chain", "base"));
    expect(await ids("--chain", "solana")).toEqual(["acme/vault"]);
    expect(await ids("--on", "--tag", "lending")).toEqual([
      "acme/swap",
      "acme/core",
    ]);
    expect(await ids("--tag", "dex")).toEqual([""]);
  });

  it("shows one package, with nothing its name could do to the terminal", async () => {
    const lend = await cli(
      "library",
      "show",
      "acme/lend",
      "--private-key",
      KEY,
    );
    expect(lend.code).toBe(0);
    expect(lend.stdout).toContain(
      "off (off by default) · verified · release 1",
    );
    expect(lend.stdout).toContain("Tools\n  get_rates  Rates now");
    expect(lend.stdout).toContain("Instructions\n  lend  How to lend");
    const vault = await cli("library", "show", "4", "--private-key", KEY);
    expect(vault.stdout).toContain("Prepares EVM and Solana transactions");
    expect(vault.stdout).toContain("Its own rules can block a bad call");
    expect(vault.stdout).toContain("Not verified by Aomi.");
    expect(vault.stdout).not.toContain("\u001b");
  });

  it("switches a package in the named thread", async () => {
    const thread = ["--thread", "t 1", "--private-key", KEY];
    await cli("library", "on", "acme/lend", ...thread);
    const sent = requests.filter((r) => r.key.includes("/packages"));
    expect(sent.map((r) => new URL(r.url).search)).toEqual([
      "?thread_id=t%201",
      "?thread_id=t%201",
    ]);
  });

  /** Run with `text` on stdin. */
  const typed = async (text: string, ...argv: string[]) => {
    const stdin = Object.getOwnPropertyDescriptor(process, "stdin");
    Object.defineProperty(process, "stdin", {
      value: Readable.from([text]),
      configurable: true,
    });
    try {
      return await cli(...argv, "--private-key", KEY);
    } finally {
      Object.defineProperty(process, "stdin", stdin!);
    }
  };

  it("lists model keys separately from session secrets across both command spellings", async () => {
    const path = "GET /v1/account/keys";
    routes[path] = { names: ["BYOK:anthropic", "TOKEN"] };
    try {
      expect((await typed("", "model-keys", "list", "--json")).stdout).toBe(
        '"anthropic"\n',
      );
      expect((await typed("", "secrets", "list", "--json")).stdout).toBe(
        '"TOKEN"\n',
      );
      expect((await typed("", "secret", "list")).stdout).toBe("TOKEN\n");
    } finally {
      delete routes[path];
    }
  });

  it("reads a line per session secret and warns once for values in argv", async () => {
    const path = "POST /v1/account/keys";
    routes[path] = { handles: { ONE: "$SECRET:ONE", TWO: "$SECRET:TWO" } };
    try {
      const current = await typed(
        "first value\r\nsecond value\n",
        "secrets",
        "add",
        "ONE",
        "TWO",
      );
      expect(current.code).toBe(0);
      expect(current.stderr).toBe("");
      expect(JSON.parse(requests.at(-1)!.body).secrets).toEqual({
        ONE: "first value",
        TWO: "second value",
      });
      const old = await typed(
        "second value\n",
        "secret",
        "add",
        "ONE=old value",
        "TWO",
      );
      expect(old.code).toBe(0);
      expect(old.stderr).toBe(
        "values in argv end up in shell history; pipe them on stdin\n",
      );
      expect(old.stdout).not.toContain("old value");
      expect(JSON.parse(requests.at(-1)!.body).secrets).toEqual({
        ONE: "old value",
        TWO: "second value",
      });
      expect(
        (await typed("only one\n", "secrets", "add", "ONE", "TWO")).code,
      ).toBe(2);
    } finally {
      delete routes[path];
    }
  });

  it("claims no check for an unverified release", async () => {
    routes["GET /api/account/packages"] = {
      packages: [{ ...packages[2], verified: false }],
    };
    const { stdout } = await cli(
      "library",
      "show",
      "acme/lend",
      "--private-key",
      KEY,
    );
    expect(stdout).not.toContain("checked");
    expect(stdout).toContain("Its own rules can block a bad call");
  });

  it("says a verified release without checks of its own is partly covered", async () => {
    const { stdout } = await cli(
      "library",
      "show",
      "acme/swap",
      "--private-key",
      KEY,
    );
    expect(stdout).toContain(
      "no check of its own: what it prepares is partly covered",
    );
  });

  it("takes no code on the command line", async () => {
    expect((await cli("library", "activate", "code")).code).toBe(2);
  });

  it("adds an unverified package off until its notice is accepted", async () => {
    const asked = await typed(" code \n", "library", "activate");
    expect(asked.code).toBe(1);
    expect(asked.stderr).toContain("acme/vault is added, but off");
    expect(asked.stderr).toContain("Not verified by Aomi.");
    expect(requests.some((r) => r.key.startsWith("PUT"))).toBe(false);
    expect(requests.find((r) => r.key.endsWith("activate"))?.body).toBe(
      '{"code":"code"}',
    );
    const yes = await typed("c", "library", "activate", "--yes");
    expect(yes.code).toBe(0);
    expect(yes.stdout).toBe("acme/vault is on\n");
  });

  it("adds a verified package on, without asking", async () => {
    routes["POST /api/account/packages/activate"] = packages[0];
    const { code, stdout } = await typed("code", "library", "activate");
    expect(code).toBe(0);
    expect(stdout).toBe("acme/swap is added and on\n");
    expect(requests.some((r) => r.key.startsWith("PUT"))).toBe(false);
  });

  it("removes only a package added with a code, once confirmed", async () => {
    const remove = (...args: string[]) =>
      cli("library", "remove", ...args, "--private-key", KEY);
    expect((await remove("acme/vault")).code).toBe(2);
    expect((await remove("acme/lend", "--yes")).stderr).toContain(
      "was not added with a code",
    );
    expect(requests.some((r) => r.key.startsWith("DELETE"))).toBe(false);
    expect((await remove("acme/vault", "--yes")).stdout).toBe(
      "acme/vault is removed\n",
    );
  });

  it("refuses off for an agent-listed package and exits non-zero", async () => {
    const { code, stderr } = await cli(
      "library",
      "off",
      "acme/core",
      "--private-key",
      KEY,
    );
    expect(code).toBe(1);
    expect(stderr).toContain("the agent lists it");
    expect(requests.some((r) => r.key.startsWith("PUT"))).toBe(false);
  });

  it("connects a slot from stdin and never prints the value", async () => {
    const { code, stdout, stderr } = await typed(
      "s3cret-value\n",
      ...["library", "connect", "acme/swap", "API_KEY"],
    );
    expect(code).toBe(0);
    expect(stdout).toBe("API_KEY connected\n");
    expect(stdout + stderr).not.toContain("s3cret-value");
    const sent = requests.find((r) => r.key.startsWith("PUT"));
    expect(sent?.body).toBe('{"value":"s3cret-value"}');
  });
});

describe("aomi rules", () => {
  const WALLET = "6f1c2b8e-0000-4000-8000-000000000001";
  const CHANGE = "9a000000-0000-4000-8000-000000000009";
  const FRIEND = "0x4e27000000000000000000000000000000000001";
  const [BASE_ID, SOLANA_ID] = ["eip155:8453", "solana:main"];
  const change = {
    id: CHANGE,
    wallet: { id: WALLET, name: "Trading" },
    state: "waiting",
    by: { kind: "agent", name: "Claude" },
    note: null,
    base: 3,
    made_at: Date.UTC(2026, 11, 22, 9, 30) / 1000,
    expires_at: Math.floor(Date.now() / 1000) + 23 * 3600 + 600,
    decided_at: null,
    lines: [
      {
        text: "Aave limit on Base: 100 to 150 USDC a week",
        looser: true,
        title: "Aave limit",
        place: "Base",
        from: "100",
        to: "150 USDC a week",
        mark: { app: "aave" },
      },
    ],
    sign: [],
  };
  const all = {
    id: "all",
    action: "spend",
    token: "usdc",
    amount: "200",
    per: "week",
  };
  const aave = { ...all, id: "aave-usdc", amount: "100" };
  const app = { who: "aave", chains: [BASE_ID], access: "run", limits: [aave] };
  const access = (value: string) => ({
    value,
    text: value === "run" ? "Runs without asking" : "Asks you first",
    on_chain: [],
    waiting: [],
    you_sign: [],
  });
  const cover = (id: string, text: string, used: string) => ({
    id,
    text,
    used,
    left: "0",
    on_chain: [],
    waiting: [],
  });
  const held = {
    everywhere: [{ ...all, since: 1 }],
    apps: [{ ...app, limits: [{ ...aave, since: 1 }] }],
    addresses: [],
    other_apps: "run",
  };
  const body = {
    wallet: { id: WALLET, name: "Trading", standing: "active" },
    revision: 3,
    rules: held,
    coverage: {
      everywhere: [cover("all", "Spend 200 USDC a week", "85")],
      apps: [
        {
          app: "aave",
          name: "Aave",
          chains: [BASE_ID],
          access: access("run"),
          limits: [cover("aave-usdc", "Spend 100 USDC a week", "40")],
        },
      ],
      addresses: [],
      other_apps: access("run"),
      unread: [],
    },
    waiting: null as object | null,
    read_at: {},
  };
  const catalog = {
    apps: [
      {
        id: "aave",
        name: "Aave",
        icon: null,
        chains: [BASE_ID],
        actions: ["spend"],
        markets: [],
        protectable: [],
      },
      {
        id: "jupiter",
        name: "Jupiter",
        icon: null,
        chains: [SOLANA_ID],
        actions: ["spend"],
        markets: [],
        protectable: [],
      },
    ],
    tokens: [
      {
        id: "usdc",
        symbol: "USDC",
        name: "USD Coin",
        icon: null,
        chains: [BASE_ID],
      },
      {
        id: "eth",
        symbol: "ETH",
        name: "Ether",
        icon: null,
        chains: [BASE_ID],
      },
    ],
    chains: [
      { id: BASE_ID, name: "Base", protectable: true },
      { id: SOLANA_ID, name: "Solana", protectable: true },
    ],
  };
  const at = `/v1/account/wallets/${WALLET}/rules`;
  const paths = {
    wallets: "GET /v1/account/agent-wallets",
    rules: `GET ${at}`,
    protection: `GET /v1/account/wallets/${WALLET}/protection`,
    write: `POST ${at}`,
    propose: `POST ${at}/propose`,
    changes: `GET ${at}/changes`,
    catalog: "GET /v1/account/rules/catalog",
    change: `GET /v1/account/rule-changes/${CHANGE}`,
    answer: `POST /v1/account/rule-changes/${CHANGE}`,
  };
  const rules = (...argv: string[]) =>
    cli("rules", ...argv, "--private-key", KEY);
  const sentTo = (key: string) =>
    requests
      .filter((request) => request.key === key)
      .map((request) => JSON.parse(request.body));
  const saved = { status: "applied", rules: body, sign: [] };
  const waiting = {
    status: "waiting",
    rules: { ...body, waiting: change },
    sign: [],
  };
  const fail = (status: number, error: string) => () =>
    Response.json({ error }, { status });
  // The rules as they are sent back: the server owns `since`.
  const sent = { ...held, everywhere: [all], apps: [app] };
  beforeEach(() => {
    const wallet = (id: string, name: string, archived_at: number | null) => ({
      id,
      name,
      paused: false,
      archived_at,
      agent: null,
      last_used_at: null,
      created_at: 1,
      addresses: [],
      connections: [],
    });
    routes[paths.wallets] = {
      pause_all: false,
      wallets: [wallet(WALLET, "Trading", null), wallet("archived", "Old", 5)],
    };
    routes[paths.rules] = body;
    // An older server.
    routes[paths.protection] = fail(404, "not_found");
    routes[paths.write] = saved;
    routes[paths.catalog] = catalog;
    routes[paths.change] = change;
    routes[paths.answer] = saved;
  });
  afterEach(() => {
    for (const key of Object.values(paths)) delete routes[key];
  });

  it("says for every place what runs, its limits and what they used", async () => {
    routes[paths.rules] = { ...body, waiting: change };
    const { code, stdout } = await rules();
    expect(code).toBe(0);
    expect(stdout.split("\n")).toEqual([
      "Trading",
      "  Everywhere     Spend 200 USDC a week       85 used",
      "  Aave           Runs without asking · Base",
      "                 Spend 100 USDC a week       40 used",
      "  Other apps     Runs without asking",
      "  New addresses  Asks you first",
      `  Waiting for you · ${CHANGE} · 23 h left`,
      "    ↑ Aave limit on Base: 100 to 150 USDC a week",
      "",
    ]);
    expect(requests.some((r) => r.key.includes("archived"))).toBe(false);
  });

  describe("with on-chain protection", () => {
    const chain = (id: string, state: string, text = "") => ({
      chain: id,
      state,
      text,
      offered: true,
      why_not: null,
      read_at: 1,
      parts: [],
    });
    const protection = (extra: object = {}) => ({
      wallet: body.wallet,
      revision: 3,
      text: "",
      owners: {
        evm: { address: `0x${"7a".repeat(20)}`, name: "Rabby" },
        solana: null,
      },
      chains: [chain(BASE_ID, "on"), chain(SOLANA_ID, "off")],
      open: null,
      recovery: { wallets: [], tokens: [] },
      ...extra,
    });
    const covered = {
      ...body,
      coverage: {
        ...body.coverage,
        everywhere: [{ ...body.coverage.everywhere[0]!, on_chain: [BASE_ID] }],
        apps: [
          {
            ...body.coverage.apps[0]!,
            access: { ...access("run"), on_chain: [BASE_ID] },
          },
        ],
      },
    };
    const open = (state: string) => ({
      id: "p1",
      kind: "on",
      revision: 3,
      lines: [],
      notes: [],
      steps: [
        {
          id: "s1",
          chain: SOLANA_ID,
          part: "roles",
          title: "Spending and apps",
          text: "",
          lines: [],
          state,
          signer: SOLANA_ID,
          error: null,
        },
      ],
      next: null,
      done: false,
      text: "",
    });

    it("says a chain that can't be read checks nothing", async () => {
      routes[paths.rules] = covered;
      routes[paths.protection] = protection({
        chains: [
          chain(BASE_ID, "unread", "Can't check Base right now"),
          chain(SOLANA_ID, "on"),
        ],
      });
      const { stdout } = await rules();
      expect(stdout).toContain("Trading · protected on Solana");
      expect(stdout).toMatch(/Everywhere .* can't check Base\n/);
      expect(stdout).not.toMatch(/ on chain\n/);
    });

    it("names a chain only the rules' own read knows nothing of", async () => {
      routes[paths.rules] = {
        ...body,
        coverage: { ...body.coverage, unread: [BASE_ID] },
      };
      routes[paths.protection] = protection();
      const { stdout } = await rules();
      expect(stdout).toMatch(/Everywhere .* can't check Base\n/);
      expect(stdout).toMatch(/Aave .* can't check Base\n/);
      // What an app does inside itself only Aomi counts.
      expect(stdout).toMatch(/Spend 100 USDC .* Aomi only\n/);
    });

    it("says a chain's own count where less is left", async () => {
      const [limit] = covered.coverage.everywhere;
      const per_chain = [
        { chain: BASE_ID, used: "150", left: "50", read_at: 1 },
      ];
      routes[paths.rules] = {
        ...covered,
        coverage: {
          ...covered.coverage,
          everywhere: [{ ...limit!, left: "115", per_chain }],
        },
      };
      routes[paths.protection] = protection();
      expect((await rules()).stdout).toMatch(
        /Everywhere .* 150 used on Base +on chain\n/,
      );
    });

    it("says where it is on, and who checks each line", async () => {
      routes[paths.rules] = covered;
      routes[paths.protection] = protection();
      const { stdout } = await rules();
      expect(stdout.split("\n").slice(0, 6)).toEqual([
        "Trading · protected on Base",
        "  Everywhere     Spend 200 USDC a week       85 used  on chain",
        "  Aave           Runs without asking · Base           on chain",
        "                 Spend 100 USDC a week       40 used  Aomi only",
        "  Other apps     Runs without asking",
        "  New addresses  You sign on Base",
      ]);
    });

    it("says where the other apps don't run by themselves", async () => {
      routes[paths.rules] = {
        ...covered,
        coverage: {
          ...covered.coverage,
          other_apps: { ...access("run"), you_sign: [BASE_ID] },
        },
      };
      routes[paths.protection] = protection();
      expect((await rules()).stdout).toMatch(
        /Other apps +Runs without asking, you sign on Base\n/,
      );
    });

    it.each([
      ["todo", /Sign for Solana: \S+\/rules/],
      ["sent", /Waiting for Solana/],
    ])("never calls a chain protected that is %s", async (state, says) => {
      routes[paths.protection] = protection({
        chains: [chain(BASE_ID, "off"), chain(SOLANA_ID, "waiting")],
        open: open(state),
      });
      const { stdout } = await rules();
      expect(stdout).toMatch(says);
      expect(stdout).not.toMatch(/protected on/i);
      expect((await rules("protection")).stdout).toMatch(says);
    });

    it("says when a chain or all of it can't be read", async () => {
      routes[paths.protection] = protection({
        chains: [chain(BASE_ID, "unread", "Can't check Base right now")],
      });
      expect((await rules()).stdout).toContain("Can't check Base right now");
      routes[paths.protection] = fail(403, "scope_denied");
      const { code, stdout } = await rules();
      expect(code).toBe(0);
      expect(stdout).toContain("This sign-in can't read on-chain protection");
      expect(stdout).toContain("Runs without asking");
    });

    it("is silent about a chain that doesn't answer and has no protection", async () => {
      routes[paths.protection] = protection({
        chains: [
          {
            ...chain(
              "eip155:42161",
              "unread",
              "Can't check Arbitrum right now",
            ),
            offered: false,
            parts: [],
          },
        ],
      });
      expect((await rules()).stdout).not.toContain("Can't check");
    });

    it("prints the page to sign on after an edit a chain checks, and never signs", async () => {
      routes[paths.write] = {
        ...saved,
        sign: [{ chain: BASE_ID, part: "spending", text: "Sign Base" }],
      };
      const { code, stdout } = await rules(
        "set",
        "everywhere",
        "300",
        "usdc",
        "week",
      );
      expect(code).toBe(3);
      expect(stdout).toMatch(/Saved\nSign for Base: \S+\/rules/);
      expect(requests.some(({ key }) => /prepare|submit/.test(key))).toBe(
        false,
      );
    });

    it("prints the page to sign on after a yes to a change a chain checks", async () => {
      routes[paths.answer] = {
        ...saved,
        sign: [{ chain: BASE_ID, part: "spending", text: "Sign Base" }],
      };
      const { code, stdout } = await rules("approve", CHANGE);
      expect(code).toBe(3);
      expect(stdout).toMatch(/Saved\nSign for Base: \S+\/rules/);
    });

    it("says off, or that there is none", async () => {
      routes[paths.protection] = protection({
        chains: [chain(BASE_ID, "off")],
      });
      expect((await rules("protection")).stdout).toMatch(
        /On-chain protection is off\nChange it at \S+\/rules/,
      );
      routes[paths.protection] = fail(404, "not_found");
      expect((await rules("protection")).stdout).toBe(
        "No on-chain protection here\n",
      );
    });
  });

  it.each<[string, string[], object]>([
    [
      "a new Everywhere limit",
      ["everywhere", "1", "eth", "day"],
      {
        ...sent,
        everywhere: [
          all,
          { action: "spend", token: "eth", amount: "1", per: "day" },
        ],
      },
    ],
    [
      "one that counts the same in its place",
      ["aave", "150", "USDC", "week"],
      { ...sent, apps: [{ ...app, limits: [{ ...aave, amount: "150" }] }] },
    ],
    [
      "a new app on all its chains",
      ["Jupiter", "50", "usdc", "week"],
      {
        ...sent,
        apps: [
          app,
          {
            who: "jupiter",
            chains: [SOLANA_ID],
            access: "run",
            limits: [
              { action: "spend", token: "usdc", amount: "50", per: "week" },
            ],
          },
        ],
      },
    ],
    [
      "ask me every time, with the limits kept",
      ["aave", "--ask"],
      { ...sent, apps: [{ ...app, access: "ask" }] },
    ],
    [
      "a named address",
      [FRIEND, "20", "usdc", "week", "--name", "Rent", "--on", "base"],
      {
        ...sent,
        addresses: [
          {
            who: FRIEND,
            name: "Rent",
            chains: [BASE_ID],
            access: "run",
            limits: [
              { action: "send", token: "usdc", amount: "20", per: "week" },
            ],
          },
        ],
      },
    ],
    ["the other apps", ["other-apps", "--ask"], { ...sent, other_apps: "ask" }],
  ])("sets %s", async (_what, argv, next) => {
    const { code, stdout } = await rules("set", ...argv);
    expect(code).toBe(0);
    expect(stdout).toMatch(/^Saved\nTrading\n/);
    expect(sentTo(paths.write)).toEqual([{ revision: 3, rules: next }]);
  });

  it.each([
    ["everywhere", "100"],
    ["everywhere", "100", "usdc", "month"],
    ["everywhere", "0", "usdc", "week"],
    ["everywhere", "1", "nope", "week"],
    ["nowhere", "1", "usdc", "week"],
    ["aave", "--on", "mars"],
    ["other-apps"],
  ])(
    "sends nothing for what it cannot read: set %s %s %s %s",
    async (...argv) => {
      const { code } = await rules("set", ...argv.filter(Boolean));
      expect(code).toBe(2);
      expect(sentTo(paths.write)).toEqual([]);
    },
  );

  it("raises the limit a trade names, and refuses one that is gone", async () => {
    expect((await rules("raise", "aave-usdc", "150")).code).toBe(0);
    expect(sentTo(paths.write)).toMatchObject([
      { rules: { apps: [{ limits: [{ id: "aave-usdc", amount: "150" }] }] } },
    ]);
    const missing = await rules("raise", "gone", "150");
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain("No limit gone on this wallet");
    expect(sentTo(paths.write)).toHaveLength(1);
  });

  it("removes a place with its limits, or only its limits on one token", async () => {
    await rules("remove", "aave");
    await rules("remove", "aave", "usdc");
    await rules("remove", "everywhere", "usdc");
    expect(sentTo(paths.write).map((write) => write.rules)).toEqual([
      { ...sent, apps: [] },
      { ...sent, apps: [{ ...app, limits: [] }] },
      { ...sent, everywhere: [] },
    ]);
    const missing = await rules("remove", "jupiter");
    expect(missing.code).toBe(1);
    expect((await rules("remove", "everywhere", "eth")).code).toBe(1);
    expect(sentTo(paths.write)).toHaveLength(3);
  });

  it("knows an address in any case, and keeps it as it is saved", async () => {
    const rent = {
      who: FRIEND,
      name: "Rent",
      chains: [BASE_ID],
      access: "run",
      limits: [],
    };
    routes[paths.rules] = {
      ...body,
      rules: { ...held, addresses: [rent] },
      coverage: {
        ...body.coverage,
        addresses: [
          {
            address: FRIEND,
            name: "Rent",
            chains: [BASE_ID],
            access: access("run"),
            limits: [],
          },
        ],
      },
    };
    const pasted = FRIEND.replace("4e27", "4E27");
    expect((await rules("set", pasted, "--ask")).code).toBe(0);
    expect((await rules("remove", pasted)).code).toBe(0);
    expect(sentTo(paths.write).map((write) => write.rules)).toEqual([
      { ...sent, addresses: [{ ...rent, access: "ask" }] },
      sent,
    ]);
  });

  it("asks for the change where this sign-in may not save, with the page to answer it", async () => {
    routes[paths.write] = fail(403, "scope_denied");
    routes[paths.propose] = waiting;
    const { code, stdout } = await rules("set", "aave", "150", "usdc", "week");
    expect(code).toBe(3);
    expect(stdout).toBe(
      `Waiting for you\n  ↑ Aave limit on Base: 100 to 150 USDC a week\nSave or reject it at ${BASE}/rules/${CHANGE}\n`,
    );
    expect(sentTo(paths.propose)).toEqual(sentTo(paths.write));
  });

  it("says when the rules moved, and when nothing changed", async () => {
    routes[paths.write] = fail(409, "rules_changed");
    const moved = await rules("set", "aave", "150", "usdc", "week");
    expect(moved.code).toBe(1);
    expect(moved.stderr).toContain("The rules changed: aomi rules");
    expect(sentTo(paths.write)).toHaveLength(1);
    routes[paths.write] = fail(409, "rules_unchanged");
    const same = await rules("set", "aave", "100", "usdc", "week");
    expect(same.code).toBe(0);
    expect(same.stdout).toContain("No change");
  });

  it("lists what changed and who did it", async () => {
    routes[paths.changes] = { changes: [change], next: null };
    const { stdout } = await rules("changes");
    expect(stdout.split("\n")).toEqual([
      "WHEN              BY      STATE    WHAT",
      "2026-12-22 09:30  Claude  waiting  ↑ Aave limit on Base: 100 to 150 USDC a week",
      "",
    ]);
  });

  it.each([
    ["approve", "approve", "Saved"],
    ["decline", "decline", "Rejected"],
  ])(
    "%ss a change with the session it signed in with",
    async (verb, answer, done) => {
      const { code, stdout } = await rules(verb, CHANGE);
      expect(code).toBe(0);
      expect(stdout).toContain(`${done}\nTrading`);
      expect(requests.find((r) => r.key === paths.answer)).toMatchObject({
        auth: "Bearer session-token",
        body: JSON.stringify({ answer }),
      });
    },
  );

  it("refuses a change that no longer waits", async () => {
    routes[paths.change] = { ...change, state: "applied" };
    const late = await rules("approve", CHANGE);
    expect(late.code).toBe(1);
    expect(late.stderr).toContain(
      "This change isn't waiting for you (applied)",
    );
  });

  it.each(["approve", "decline"])(
    "refuses to %s a change of another wallet than --wallet",
    async (verb) => {
      const OTHER = "6f1c2b8e-0000-4000-8000-000000000002";
      const { code, stderr } = await rules(verb, CHANGE, "--wallet", OTHER);
      expect(code).toBe(1);
      expect(stderr).toContain(
        `error: Change ${CHANGE} is for wallet ${WALLET}, not ${OTHER}. Nothing was decided`,
      );
      expect(requests.some((r) => r.key === paths.answer)).toBe(false);
      expect((await rules(verb, CHANGE, "--wallet", "trading")).code).toBe(0);
    },
  );
});
