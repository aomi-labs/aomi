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

// With `fake` on (the policy deploy tests), the local Solana key never
// reaches a node: what it is asked to sign and to broadcast is only recorded.
const chain = vi.hoisted(() => {
  const asked = { signed: [] as unknown[], sent: [] as unknown[][] };
  const fake = {
    ...asked,
    fake: false,
    /** What signing answers: a signed transaction, set below. */
    signedTransaction: "",
    sign: async (input: unknown) => {
      asked.signed.push(input);
      return { signedTransaction: fake.signedTransaction };
    },
    broadcast: async (...call: unknown[]) => {
      asked.sent.push(call);
      return "5igSent";
    },
  };
  return fake;
});
vi.mock("@aomi-labs/client/solana", async (original) => {
  const real = await original<typeof import("@aomi-labs/client/solana")>();
  return {
    ...real,
    solanaSigner: (...args: Parameters<typeof real.solanaSigner>) => {
      const signer = real.solanaSigner(...args);
      return chain.fake
        ? {
            ...signer,
            signTransaction: chain.sign,
            broadcastTransaction: chain.broadcast,
          }
        : signer;
    },
  };
});

import { main } from "./app";
import { signsWith } from "./commands/wallets";

const BASE = "https://chat.example";
const at = Date.parse("2026-10-28T00:00:00Z");
const KEY =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const SOLANA = Keypair.fromSeed(new Uint8Array(32).fill(7));
const SOLANA_KEY = bs58.encode(SOLANA.secretKey);
{
  // The fake signer's answer is a real signed transaction: the CLI reads its
  // signature before broadcasting it.
  const signed = new Transaction({
    feePayer: SOLANA.publicKey,
    recentBlockhash: SOLANA.publicKey.toBase58(),
  }).add(
    SystemProgram.transfer({
      fromPubkey: SOLANA.publicKey,
      toPubkey: SOLANA.publicKey,
      lamports: 1,
    }),
  );
  signed.sign(SOLANA);
  chain.signedTransaction = signed.serialize().toString("base64");
}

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
    [["policy"]],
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

  it("lists the commits still waiting on every page", async () => {
    const chat = "GET /v1/agent/chat/thread-9";
    const page = (cursor: string, commits: object[], has_more: boolean) => ({
      session_id: "thread-9",
      cursor,
      events: [],
      commits,
      has_more,
    });
    const first = { ...waiting, thread_id: "thread-9" };
    const later = { ...first, commit_id: "commit-later" };
    routes[chat] = [page("1", [first], true), page("2", [later], false)];
    const list = () =>
      cli("tx", "--thread", "thread-9", "--json", "--private-key", KEY);
    const { code, stdout } = await list();
    expect(code).toBe(0);
    const listed = stdout.trim().split("\n");
    expect(listed.map((line) => JSON.parse(line).commit_id)).toEqual([
      first.commit_id,
      later.commit_id,
    ]);

    // A server that never moves on is an error, not a short list.
    routes[chat] = page("1", [first], true);
    expect((await list()).code).toBe(1);
    delete routes[chat];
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
    expect(stdout).toContain("Guard coverage not reported");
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
              mode: "strict",
              policyRevision: 1,
              assessmentDigest: "a",
              eligibility: "eligible",
              reasonCode: "eligible",
              bypassedFindingIds: [],
              bypassedRequirements: [],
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

describe("aomi policy", () => {
  const WALLET = "6f1c2b8e-0000-4000-8000-000000000001";
  const CHANGE = "9a000000-0000-4000-8000-000000000009";
  const SOL = "solana:mainnet-beta/native";
  const USDC = "eip155:8453/erc20:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
  const SOL_ID = `${SOL}@protocol:jupiter`;
  const USDC_ID = `${USDC}@any`;
  const GONE = `${SOL}@protocol:jito`;
  const ADMIN = { kind: "wallet", family: "evm", address: "0xAdmin" };
  const UNTIL = Date.UTC(2099, 11, 11, 23, 59, 59) / 1000;
  const change = {
    id: CHANGE,
    agent_wallet_id: WALLET,
    wallet_name: "Trading wallet",
    lines: [{ text: "SOL on Jupiter: 0.5 → 2", loosens: true }],
    state: "awaiting_admin",
    proposed_by: "cli",
    expires_at: Math.floor(Date.now() / 1000) + 23 * 3600 + 600,
    signer: null,
    sign_message: null,
  };
  const sol = (amount = "500000000") => ({
    id: SOL_ID,
    asset: SOL,
    amount,
    to: { kind: "protocol", id: "jupiter" },
    active_until: UNTIL,
    symbol: "SOL",
    decimals: 9,
  });
  const usdc = {
    id: USDC_ID,
    asset: USDC,
    amount: "200000000",
    to: { kind: "any_protocol" },
    symbol: "USDC",
    decimals: 6,
  };
  const swig = (
    rule: string,
    state: string,
    ready = state !== "on",
    next: string | null = ready ? "transaction" : null,
  ) => ({
    rule,
    provider: "swig",
    name: "Swig",
    network: "solana:mainnet-beta",
    state,
    ready,
    left: null,
    expires_at: null,
    account: null,
    deployment_tx: null,
    note: null,
    next,
    signer: { family: "svm", address: null },
  });
  const body = {
    agent_wallet_id: WALLET,
    wallet_name: "Trading wallet",
    revision: 3,
    rules: { mode: "blacklist", rules: [sol(), usdc], linked_only: true },
    sentences: [],
    admin: { kind: "aomi_managed" },
    stopped_until: null,
    pending: null as object | null,
    enforced_by: { [SOL_ID]: ["Aomi", "Swig"], [USDC_ID]: ["Aomi"] },
    enforcement: [swig(SOL_ID, "on")],
    providers: [
      {
        provider: "swig",
        name: "Swig",
        network: "solana:mainnet-beta",
        holds: "total_period_and_destination",
        note: null,
      },
    ],
    admin_wallets: [ADMIN],
  };
  const paths = {
    wallets: "GET /v1/account/agent-wallets",
    rules: `GET /v1/account/agent-wallets/${WALLET}/policy`,
    write: `POST /v1/account/agent-wallets/${WALLET}/policy`,
    catalog: "GET /v1/account/policy/catalog",
    change: `GET /v1/account/policy-changes/${CHANGE}`,
    approve: `POST /v1/account/policy-changes/${CHANGE}/approve`,
    decline: `POST /v1/account/policy-changes/${CHANGE}/decline`,
  };
  const policy = (...argv: string[]) =>
    cli("policy", ...argv, "--private-key", KEY);
  const written = () =>
    requests
      .filter((request) => request.key === paths.write)
      .map((request) => JSON.parse(request.body));
  /** SOL on Jupiter, in lamports, until `UNTIL`. */
  const setSol = (amount: string, ...rest: string[]) =>
    policy("set", JSON.stringify({ ...sol(amount), id: undefined }), ...rest);
  /** What a command printed before its Next block. */
  const shown = (stdout: string) =>
    stdout.slice(0, stdout.indexOf("Next\n")).split("\n");
  const waiting = { ...body, pending: change };
  const answers = (status: string, rules: object = body) =>
    (routes[paths.write] = { status, rules });
  beforeEach(() => {
    const wallet = (id: string, archived_at: number | null) => ({
      id,
      name: "Trading wallet",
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
      wallets: [wallet(WALLET, null), wallet("archived", 5)],
    };
    routes[paths.rules] = body;
    routes[paths.catalog] = {
      apps: [
        { id: "jupiter", label: "Jupiter", chains: ["solana:mainnet-beta"] },
        { id: "jito", label: "Jito", chains: ["solana:mainnet-beta"] },
        { id: "uniswap", label: "Uniswap", chains: ["eip155:8453"] },
      ],
      tokens: [
        { asset: SOL, symbol: "SOL", decimals: 9, chain: "Solana" },
        { asset: USDC, symbol: "USDC", decimals: 6, chain: "Base" },
        {
          asset: "eip155:1/erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
          symbol: "USDC",
          decimals: 6,
          chain: "Ethereum",
        },
      ],
    };
    routes[paths.change] = change;
    routes[paths.approve] = { ...body, revision: 4 };
    routes[paths.decline] = body;
  });
  afterEach(() => {
    for (const key of Object.values(paths)) delete routes[key];
  });

  it("lists a wallet's mode, authority and a table of policies with where each stands on chain", async () => {
    routes[paths.rules] = {
      ...body,
      pending: change,
      enforcement: [swig(SOL_ID, "on"), swig(GONE, "on")],
    };
    const { code, stdout } = await policy();
    expect(code).toBe(0);
    expect(stdout.split("\n")).toEqual([
      `Trading wallet  ${WALLET}`,
      "  Mode: blacklist · Authority: self-approval",
      `  ${"ID".padEnd(USDC_ID.length)}  POLICY                             UNTIL           ON CHAIN`,
      `  ${SOL_ID.padEnd(USDC_ID.length)}  Up to 0.5 SOL on Jupiter (Solana)  2099-12-11 UTC  in sync (Swig)`,
      `  ${USDC_ID}  Up to 200 USDC on any app (Base)   always          Aomi only`,
      `  ${GONE.padEnd(USDC_ID.length)}  removed from Aomi                  -               on chain only`,
      "  Sends only to your linked wallets",
      `  Pending ${CHANGE} · 23 h left`,
      "    ↑ SOL on Jupiter: 0.5 → 2",
      `  On chain only: ${GONE}. Run aomi policy undeploy ${GONE}`,
      "",
    ]);
    // Archived wallets have no policies to show.
    expect(requests.some((r) => r.key.includes("archived"))).toBe(false);
  });

  it("prints the catalog, or one chain of it", async () => {
    const { stdout } = await policy("catalog", "--chain", "base");
    expect(stdout.split("\n")).toEqual([
      "APPS",
      "  ID       NAME     CHAINS",
      "  uniswap  Uniswap  eip155:8453",
      "TOKENS",
      "  SYMBOL  CHAIN  DECIMALS  ASSET",
      `  USDC    Base   6         ${USDC}`,
      "",
    ]);
    const none = await policy("catalog", "--chain", "tron");
    expect(none.code).toBe(2);
    expect(none.stderr).toContain("chain: no chain tron in the catalog");
  });

  it("sets the same policy from JSON or a file, and says where a new one goes on chain", async () => {
    const SEND = `${SOL}@address:${SOLANA.publicKey.toBase58()}`;
    const added = {
      asset: SOL,
      amount: "0",
      to: { kind: "address", address: SOLANA.publicKey.toBase58() },
    };
    routes[paths.write] = {
      status: "applied",
      rules: {
        ...body,
        rules: { ...body.rules, rules: [sol(), usdc, { ...added, id: SEND }] },
        enforcement: [swig(SOL_ID, "on"), swig(SEND, "off")],
      },
    };
    const inline = await policy("set", JSON.stringify(added));
    expect(shown(inline.stdout)).toEqual([
      `No SOL to ${SOLANA.publicKey.toBase58().slice(0, 6)}…${SOLANA.publicKey.toBase58().slice(-4)} (Solana)`,
      "TIGHTENS",
      "  FIELD   BEFORE    AFTER",
      "  amount  no limit  0 SOL",
      "  until   -         always",
      "Applied",
      "",
    ]);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "policy.json"), JSON.stringify(added));
    await policy("set", join(dir, "policy.json"));
    const [first, second] = written();
    expect(first.rules.rules).toHaveLength(3);
    expect(second).toEqual(first);
  });

  it.each([["{not json"], [JSON.stringify({ asset: SOL, to: "any" })]])(
    "refuses a policy it cannot read, and sends nothing (%#)",
    async (input) => {
      const { code } = await policy("set", input);
      expect(code).toBe(2);
      expect(written()).toEqual([]);
    },
  );

  it("says the policies changed when the write is refused again after the SDK's one retry", async () => {
    routes[paths.write] = () =>
      Response.json({ error: "rules_changed" }, { status: 409 });
    const { code, stderr } = await setSol("0.1");
    expect(code).toBe(1);
    expect(stderr).toContain("the policies changed: aomi policy");
    expect(written()).toHaveLength(2);
  });

  it("files and approves in one step with --yes when the authority is Aomi-managed", async () => {
    answers("waiting", waiting);
    routes[paths.approve] = {
      ...body,
      rules: { ...body.rules, rules: [sol("2000000000"), usdc] },
      enforcement: [swig(SOL_ID, "behind")],
    };
    const { code, stdout } = await setSol("2", "--yes");
    expect(code).toBe(0);
    expect(requests.at(-1)).toMatchObject({ key: paths.approve, body: "{}" });
    expect(stdout).toContain("LOOSENS");
    expect(stdout).toContain("Applied\n");
  });

  it("files only, and says --yes was not applied, when the authority is a wallet", async () => {
    answers("waiting", {
      ...body,
      admin: ADMIN,
      pending: { ...change, signer: ADMIN },
    });
    const { code, stdout } = await setSol("2", "--yes");
    expect(code).toBe(3);
    expect(requests.some((r) => r.key === paths.approve)).toBe(false);
    expect(stdout).toContain(
      [
        `Filed as ${CHANGE} · waiting for approval`,
        "--yes was not applied: authority is wallet 0xAdmin, which must sign",
      ].join("\n"),
    );
  });

  it("removes a policy", async () => {
    answers("applied", { ...body, rules: { ...body.rules, rules: [usdc] } });
    const { code, stdout } = await policy("remove", SOL_ID);
    expect(code).toBe(0);
    expect(written()[0].rules.rules).toEqual([
      { asset: USDC, amount: "200000000", to: { kind: "any_protocol" } },
    ]);
    expect(shown(stdout)).toEqual([
      "Remove: Up to 0.5 SOL on Jupiter (Solana)",
      "TIGHTENS",
      "  FIELD   BEFORE   AFTER",
      "  amount  0.5 SOL  no limit",
      "Applied",
      "",
    ]);
    const missing = await policy("remove", "nope");
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain("No policy nope on this wallet");
    expect(written()).toHaveLength(1);
  });

  it("changes the mode and the authority through the same change call", async () => {
    answers("applied");
    const strict = await policy("mode", "whitelist");
    expect(strict.stdout).toContain(
      "TIGHTENS\n  FIELD  BEFORE     AFTER\n  mode   blacklist  whitelist\nApplied",
    );
    await policy("authority", "0xadmin");
    expect(written()).toEqual([
      { rules: { ...written()[0].rules, mode: "whitelist" }, revision: 3 },
      { admin: ADMIN, revision: 3 },
    ]);
    expect((await policy("mode", "open")).code).toBe(2);
    const stranger = await policy("authority", "0xNobody");
    expect(stranger.stderr).toContain(
      "authority: 0xNobody is not a wallet linked to this account: 0xAdmin",
    );
  });

  it("approves a change with the session it signed in with", async () => {
    const { code, stdout } = await policy("approve", CHANGE);
    expect(code).toBe(0);
    expect(stdout).toContain("Approved\nTrading wallet");
    const sent = requests.find((r) => r.key === paths.approve);
    expect(sent).toMatchObject({ auth: "Bearer session-token", body: "{}" });
  });

  it("prints the page to sign on when the authority is a wallet", async () => {
    routes[paths.change] = { ...change, signer: ADMIN, sign_message: "x" };
    const { code, stdout } = await policy("approve", CHANGE);
    expect(code).toBe(3);
    expect(stdout).toContain(
      `Needs the signature of 0xAdmin. Sign at ${BASE}/policy/${CHANGE}`,
    );
    expect(requests.some((r) => r.key === paths.approve)).toBe(false);
  });

  it("declines a change, and refuses one that is no longer waiting", async () => {
    const declined = await policy("decline", CHANGE);
    expect(declined.code).toBe(0);
    expect(declined.stdout).toContain("Declined");
    routes[paths.change] = { ...change, state: "applied" };
    const late = await policy("approve", CHANGE);
    expect(late.code).toBe(1);
    expect(late.stderr).toContain(
      "This change isn't waiting for approval (applied)",
    );
  });

  it.each(["approve", "decline"])(
    "refuses to %s a change of another wallet than --wallet",
    async (verb) => {
      const OTHER = "6f1c2b8e-0000-4000-8000-000000000002";
      const { code, stderr } = await policy(verb, CHANGE, "--wallet", OTHER);
      expect(code).toBe(1);
      expect(stderr).toContain(
        `error: Change ${CHANGE} is for wallet ${WALLET}, not ${OTHER}. Nothing was decided`,
      );
      expect(requests.some((r) => r.key.endsWith(`/${verb}`))).toBe(false);
      expect((await policy(verb, CHANGE, "--wallet", WALLET)).code).toBe(0);
    },
  );

  it("takes the server's word on whether anything changed, not the rows it shows", async () => {
    // The same amount and end as held, and the server still applied a change.
    answers("applied");
    expect(shown((await setSol("500000000")).stdout)).toEqual([
      "Up to 0.5 SOL on Jupiter (Solana), until 2099-12-11 UTC",
      "TIGHTENS",
      "Applied",
      "",
    ]);
    // Rows that differ do not make a change the server says it did not make.
    answers("unchanged");
    const unchanged = await setSol("2000000000");
    expect(unchanged.code).toBe(0);
    expect(unchanged.stdout).toContain("No change\n");
    expect(unchanged.stdout).not.toContain("FIELD");
  });

  it("removes the policy the prefix named first, or nothing, when the policies moved under the write", async () => {
    const JITO = { ...sol(), id: `${SOL}@protocol:jito` };
    let reads = 0;
    // Jupiter is gone by the second read, and the same prefix now names Jito.
    routes[paths.rules] = () =>
      (reads += 1) === 1
        ? body
        : {
            ...body,
            revision: 4,
            rules: { ...body.rules, rules: [JITO] },
            enforcement: [],
          };
    routes[paths.write] = () =>
      Response.json({ error: "rules_changed" }, { status: 409 });
    const { code, stderr } = await policy("remove", `${SOL}@protocol:j`);
    expect(code).toBe(1);
    expect(stderr).toContain(`error: No policy ${SOL_ID} on this wallet`);
    expect(reads).toBe(2);
    expect(written()).toHaveLength(1);
  });

  it("matches a Solana authority address exactly, and an EVM one in either case", async () => {
    const OWNER = SOLANA.publicKey.toBase58();
    routes[paths.rules] = {
      ...body,
      admin_wallets: [
        { kind: "wallet", family: "svm", address: OWNER },
        ...body.admin_wallets,
      ],
    };
    answers("applied");
    const other = await policy("authority", OWNER.toLowerCase());
    expect(other.code).toBe(1);
    expect(other.stderr).toContain(
      `authority: ${OWNER.toLowerCase()} is not a wallet linked to this account`,
    );
    expect(written()).toEqual([]);
    expect((await policy("authority", OWNER)).code).toBe(0);
    expect((await policy("authority", "0xADMIN")).code).toBe(0);
    expect(written().map((sent) => sent.admin.address)).toEqual([
      OWNER,
      "0xAdmin",
    ]);
  });

  describe("deploy and undeploy", () => {
    const OWNER = SOLANA.publicKey.toBase58();
    const steps = {
      prepare: `POST /v1/account/agent-wallets/${WALLET}/policy/enforcement/swig/prepare`,
      confirm: `POST /v1/account/agent-wallets/${WALLET}/policy/enforcement/swig/confirm`,
    };
    const owned = (rule: string, state: string) => ({
      ...swig(rule, state, state !== "on", "transaction"),
      signer: { family: "svm", address: OWNER },
    });
    // A local key sends only for a production Aomi.
    const run = (...argv: string[]) =>
      cli(
        "policy",
        ...argv,
        "--solana-private-key",
        SOLANA_KEY,
        "--backend-url",
        "https://aomi.chat",
      );
    const sent = (step: keyof typeof steps) =>
      requests
        .filter((request) => request.key === steps[step])
        .map((request) => JSON.parse(request.body));
    const owns = "GET /v1/account/wallets";
    const transaction = {
      action: {
        kind: "transaction",
        network: "solana:mainnet-beta",
        unsigned_base64: "dW5zaWduZWQ=",
      },
    };
    beforeEach(() => {
      chain.fake = true;
      chain.signed.length = 0;
      chain.sent.length = 0;
      routes[owns] = {
        wallets: [
          {
            id: "w_1",
            kind: "browser",
            family: "svm",
            address: OWNER,
            label: "Phantom",
          },
        ],
      };
      routes[paths.rules] = { ...body, enforcement: [swig(SOL_ID, "off")] };
      routes[steps.prepare] = transaction;
      routes[steps.confirm] = { rules: body };
    });
    afterEach(() => {
      chain.fake = false;
      for (const key of [...Object.values(steps), owns]) delete routes[key];
    });

    it("sends nothing for an Aomi that is not production", async () => {
      const { code, stderr } = await cli(
        "policy",
        "deploy",
        SOL_ID,
        "--yes",
        "--solana-private-key",
        SOLANA_KEY,
      );
      expect(code).toBe(3);
      expect(stderr).toContain("This Aomi is not production");
      expect(chain.signed).toEqual([]);
      expect(chain.sent).toEqual([]);
    });

    it("deploys with the local signer: the checks, the three steps, then where it stands", async () => {
      const { code, stdout } = await run("deploy", SOL_ID, "--yes");
      expect(code).toBe(0);
      expect(shown(stdout)).toEqual([
        "Deploy: Up to 0.5 SOL on Jupiter (Solana)",
        "  provider     Swig on solana:mainnet-beta",
        `  signer       ${OWNER} (local key) will own it on chain`,
        "  action       Solana transaction",
        "  prepare      ready to sign",
        "  sign + send  sent 5igSent",
        "  confirm      Aomi read the chain",
        "On chain: in sync (Swig)",
        "",
      ]);
      const request = {
        network: "solana:mainnet-beta",
        rule: SOL_ID,
        revision: 3,
        owner: OWNER,
      };
      expect(sent("prepare")).toEqual([request]);
      expect(sent("confirm")).toEqual([request]);
      expect(chain.signed).toEqual([
        { transactionBase64: "dW5zaWduZWQ=", cluster: "solana:mainnet" },
      ]);
      expect(chain.sent).toEqual([[chain.signedTransaction, "solana:mainnet"]]);
    });

    it("asks before signing, and signs nothing without an answer", async () => {
      const { code, stderr } = await run("deploy", SOL_ID);
      expect(code).toBe(2);
      expect(stderr).toContain("Pass --yes outside a terminal");
      expect(sent("prepare")).toEqual([]);
      expect(chain.signed).toEqual([]);
    });

    it("takes a policy Aomi no longer holds off the chain", async () => {
      routes[paths.rules] = { ...body, enforcement: [owned(GONE, "on")] };
      const { code, stdout } = await run("undeploy", GONE, "--yes");
      expect(code).toBe(0);
      expect(stdout).toContain(`Undeploy: ${GONE}\n`);
      expect(stdout).toContain("(local key) owns this policy");
      expect(stdout).toContain("On chain: nothing\n");
      expect(sent("prepare")).toEqual([
        {
          network: "solana:mainnet-beta",
          rule: GONE,
          revision: 3,
          owner: OWNER,
          remove: true,
        },
      ]);
      expect(chain.sent).toHaveLength(1);
    });

    it("stops when Aomi asks for another action than the one confirmed", async () => {
      routes[steps.prepare] = {
        action: {
          kind: "typed_data",
          network: "solana:mainnet-beta",
          typed_data: { domain: {}, types: {}, primaryType: "X", message: {} },
        },
      };
      const { code, stderr } = await run("deploy", SOL_ID, "--yes");
      expect(code).toBe(1);
      expect(stderr).toContain("Nothing was signed");
      expect(sent("confirm")).toEqual([]);
    });

    it.each([
      [
        "a policy its provider holds in whitelist mode only",
        ["deploy", SOL_ID],
        { enforcement: [] },
        1,
        "Swig holds policies only in whitelist mode, and this wallet is in blacklist mode: aomi policy mode whitelist",
      ],
      [
        "a local key that is not one of the account's wallets, before it asks",
        ["deploy", SOL_ID],
        { wallets: [] },
        3,
        `The local signer ${OWNER} is not one of this account's wallets, so it cannot own this policy. Sign in with it (--solana-private-key without --private-key) or link it to this account at https://aomi.chat. Nothing was signed`,
      ],
      [
        "a policy Aomi no longer holds",
        ["deploy", GONE],
        { enforcement: [owned(GONE, "on")] },
        1,
        `Aomi no longer holds ${GONE}. To take it off the chain: aomi policy undeploy ${GONE}`,
      ],
      [
        "a policy no provider can hold",
        ["deploy", USDC_ID],
        {},
        1,
        "No on-chain provider can hold this policy. Aomi checks it on every commit",
      ],
      [
        "a provider that declines, with its reason",
        ["deploy", SOL_ID],
        {
          enforcement: [
            { ...swig(SOL_ID, "off", false), note: "Too many apps." },
          ],
        },
        1,
        "No on-chain provider can hold this policy (Too many apps.)",
      ],
      [
        "a signer that is not the owner",
        ["deploy", SOL_ID],
        {
          enforcement: [
            {
              ...swig(SOL_ID, "behind"),
              signer: { family: "svm", address: "SomeoneElse1111" },
            },
          ],
        },
        1,
        `The local signer ${OWNER} is not SomeoneElse1111, the wallet that owns this policy. Nothing was signed`,
      ],
      [
        "an unknown policy",
        ["deploy", "nope"],
        {},
        1,
        "No policy nope on this wallet or on chain",
      ],
      [
        "an undeploy with nothing on chain",
        ["undeploy", SOL_ID],
        {},
        1,
        `Nothing on chain for ${SOL_ID}`,
      ],
      [
        "an unknown provider",
        ["deploy", SOL_ID, "--provider", "metamask"],
        {},
        1,
        "No provider metamask on this wallet: swig",
      ],
    ])("refuses %s", async (_, argv, state, exit, error) => {
      const { wallets, ...held } = state as { wallets?: object[] };
      if (wallets) routes[owns] = { wallets };
      routes[paths.rules] = { ...(routes[paths.rules] as object), ...held };
      const { code, stderr } = await run(...argv, "--yes");
      expect(code).toBe(exit);
      expect(stderr).toContain(`error: ${error}`);
      expect(sent("prepare")).toEqual([]);
      expect(chain.signed).toEqual([]);
    });

    it("prints where to deploy and exits 3 when no local key is the owner's kind", async () => {
      // An EVM key only: the Solana owner is an embedded wallet.
      const { code, stderr } = await policy("deploy", SOL_ID, "--yes");
      expect(code).toBe(3);
      expect(stderr).toContain(
        `No local Solana key for the wallet that owns this policy: aomi wallets signer set, or deploy it at ${BASE}/?settings=policies&wallet=${WALLET}&policy=${encodeURIComponent(SOL_ID)}\n`,
      );
      expect(sent("prepare")).toEqual([]);
    });

    it("takes a prefix only one policy id starts with, and lists the ids an ambiguous one matches", async () => {
      const { code, stdout } = await run("deploy", "solana:", "--yes");
      expect(code).toBe(0);
      expect(stdout).toContain("Deploy: Up to 0.5 SOL on Jupiter (Solana)\n");
      expect(sent("prepare")).toMatchObject([{ rule: SOL_ID }]);
      routes[paths.rules] = {
        ...body,
        enforcement: [swig(SOL_ID, "off"), owned(GONE, "on")],
      };
      const both = await run("undeploy", `${SOL}@protocol:j`, "--yes");
      expect(both.code).toBe(1);
      expect(both.stderr).toContain(
        `error: ${SOL}@protocol:j matches 2 policies: ${SOL_ID}, ${GONE}`,
      );
      expect(sent("prepare")).toHaveLength(1);
    });

    it("refuses an empty policy id, which would start the wallet's only policy", async () => {
      routes[paths.rules] = {
        ...body,
        rules: { ...body.rules, rules: [sol()] },
        enforcement: [owned(SOL_ID, "on")],
      };
      for (const argv of [
        ["remove", ""],
        ["undeploy", "  "],
        ["deploy", ""],
      ]) {
        const { code, stderr } = await run(...argv, "--yes");
        expect(code).toBe(2);
        expect(stderr).toContain("Pass a policy id: aomi policy list");
      }
      expect(sent("prepare")).toEqual([]);
      expect(requests.some((r) => r.key === paths.write)).toBe(false);
    });

    it("follows the entry's next: no wallet action needs no local key, and an action that shows up is refused", async () => {
      // An EVM key only, and the chain needs nothing from the Solana owner.
      routes[paths.rules] = {
        ...body,
        enforcement: [{ ...owned(GONE, "behind"), next: null }],
      };
      routes[steps.prepare] = { action: null };
      const { code, stdout } = await policy("undeploy", GONE, "--yes");
      expect(code).toBe(0);
      expect(stdout).toContain(`  signer       ${OWNER} owns this policy\n`);
      expect(stdout).toContain(
        "  action       none; Aomi only reads the chain\n",
      );
      expect(stdout).toContain("  sign + send  nothing to sign\n");
      expect(sent("confirm")).toHaveLength(1);
      routes[steps.prepare] = transaction;
      const surprised = await policy("undeploy", GONE, "--yes");
      expect(surprised.code).toBe(1);
      expect(surprised.stderr).toContain("Nothing was signed");
      expect(sent("confirm")).toHaveLength(1);
      expect(chain.signed).toEqual([]);
    });

    it("names the transaction it sent when Aomi's node never shows it, and exits without an error", async () => {
      routes[steps.confirm] = () =>
        Response.json({ error: "chain_not_settled" }, { status: 409 });
      const unsettled = async (...argv: string[]) => {
        requests = [];
        const timer = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
          wake: () => void,
        ) => {
          queueMicrotask(wake);
          return 0;
        }) as never);
        try {
          return await run("deploy", SOL_ID, "--yes", ...argv);
        } finally {
          timer.mockRestore();
        }
      };
      const { code, stdout } = await unsettled();
      expect(code).toBe(0);
      expect(stdout).toContain(
        [
          "  sign + send  sent 5igSent",
          "  confirm      not on Aomi's node yet",
          "On chain: not deployed",
          "Next",
          "  aomi policy list   5igSent was sent; check again before sending anything more",
          "",
        ].join("\n"),
      );
      // The same retry limit as before, then one read of where it stands.
      expect(sent("confirm")).toHaveLength(6);
      expect(requests.at(-1)!.key).toBe(paths.rules);
      expect(chain.sent).toHaveLength(1);
      const asJson = await unsettled("--json");
      expect(JSON.parse(asJson.stdout)).toMatchObject({
        settled: false,
        transaction: "5igSent",
        on_chain: "not_deployed",
      });
    });

    it("gives the same guidance when the prepare step says the owner is not the account's", async () => {
      routes[steps.prepare] = () =>
        Response.json(
          {
            error: "account_not_found",
            message:
              "The on-chain address does not belong to this Aomi account",
          },
          { status: 404 },
        );
      const { code, stderr } = await run("deploy", SOL_ID, "--yes");
      expect(code).toBe(3);
      expect(stderr).toContain(
        `error: The local signer ${OWNER} is not one of this account's wallets`,
      );
      expect(chain.signed).toEqual([]);
    });

    it("keeps the transaction in --json when what follows the send fails", async () => {
      routes[steps.confirm] = () =>
        Response.json({ error: "rules_changed" }, { status: 409 });
      const { code, stdout, stderr } = await run(
        "deploy",
        SOL_ID,
        "--yes",
        "--json",
      );
      expect(code).toBe(1);
      expect(JSON.parse(stdout)).toMatchObject({
        error: { code: "rules_changed", transaction: "5igSent" },
      });
      expect(stderr).toContain("error: ");
      expect(chain.sent).toHaveLength(1);
    });

    it("says a policy already in sync has nothing to deploy", async () => {
      routes[paths.rules] = body;
      const { code, stdout } = await run("deploy", SOL_ID, "--yes");
      expect(code).toBe(0);
      expect(stdout).toBe("Already in sync (Swig)\n");
      expect(sent("prepare")).toEqual([]);
    });
  });

  it("says a policy waits for whitelist mode where a provider on its chain holds only that", async () => {
    routes[paths.rules] = { ...body, enforcement: [] };
    const { stdout } = await policy("list");
    expect(stdout).toMatch(/SOL on Jupiter .* needs whitelist mode\n/);
    // No provider serves Base here: that one is Aomi's alone.
    expect(stdout).toMatch(/USDC on any app .* Aomi only\n/);
  });

  it("no longer knows aomi rules", async () => {
    expect((await cli("rules")).code).toBe(2);
  });
});
