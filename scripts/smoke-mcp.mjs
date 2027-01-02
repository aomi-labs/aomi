import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const endpoint = "https://mcp-staging.aomi.dev/";
const issuer = "https://staging.aomi.chat/api/auth";

// Existing clients may cache these argument names and types. Allow additions
// and relaxed requirements without pinning descriptions or display metadata.
const baseline = {
  aomi_search: {
    string: ["q", "id", "kind", "package", "agent", "namespace"],
    integer: ["limit", "offset"],
  },
  run_code: {
    required: ["revision", "code"],
    integer: ["revision"],
    string: [
      "code",
      "mode",
      "build",
      "cap",
      "agent",
      "transactionSafetyMode",
      "agent_wallet_id",
      "sender",
      "intent",
      "session",
      "client_request_id",
    ],
    object: ["evidence"],
    array: ["packages"],
  },
  aomi_read: {
    string: ["id", "kind", "cap", "cursor", "workflow_id", "schedule_id"],
    integer: ["wait_ms"],
    boolean: ["verbose", "catalog"],
    array: ["include"],
  },
  aomi_workflow: {
    required: ["action"],
    string: [
      "action",
      "workflow_id",
      "run",
      "client_request_id",
      "tz",
      "schedule_id",
      "run_id",
    ],
    object: ["draft", "inputs", "condition"],
    integer: [
      "version",
      "trigger_at",
      "recurrence_seconds",
      "schedule_version",
    ],
    boolean: ["test"],
  },
  aomi_wallet: {
    required: ["action"],
    string: ["action", "name", "wallet_id", "client_request_id"],
    object: ["rules", "admin"],
    integer: ["revision"],
    boolean: ["instant_here"],
  },
  aomi_chat: {
    string: [
      "message",
      "session",
      "mode",
      "turn_id",
      "cursor",
      "agent",
      "agent_wallet_id",
      "wallet",
      "client_request_id",
    ],
    boolean: ["stop", "verbose"],
    array: ["packages"],
  },
  aomi_retrieve: {
    required: ["build", "digest"],
    string: ["build", "digest", "cap", "client_request_id"],
  },
  aomi_commit: {
    required: ["build", "digest"],
    string: ["build", "digest", "review", "client_request_id"],
    boolean: ["verbose"],
  },
};

export function checkTools(tools) {
  for (const [name, { required = [], ...types }] of Object.entries(baseline)) {
    const schema = tools.find((tool) => tool.name === name)?.inputSchema;
    assert.ok(schema, `Missing tool or input schema for ${name}`);
    for (const key of schema.required ?? []) {
      assert.ok(required.includes(key), `${name} now requires ${key}`);
    }
    for (const [type, keys] of Object.entries(types)) {
      for (const key of keys) {
        const accepted = [schema.properties?.[key]?.type].flat();
        assert.ok(
          accepted.includes(type) ||
            (type === "integer" && accepted.includes("number")),
          `${name}.${key} must still accept ${type}`,
        );
      }
    }
  }
}

async function smoke() {
  const options = { signal: AbortSignal.timeout(30_000), redirect: "error" };
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  const rpc = (id, method, params, status = 200) =>
    fetch(endpoint, {
      ...options,
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    }).then((response) => {
      assert.equal(
        response.status,
        status,
        `${method} returned HTTP ${response.status}`,
      );
      return response;
    });

  // The live tool list needs a token, so check the committed contract instead.
  const contract = JSON.parse(
    await readFile(
      new URL("../apps/portal/openapi/aomi-agent-v1.json", import.meta.url),
      "utf8",
    ),
  );
  const tools = contract["x-aomi-operations"].map((operation) => ({
    name: operation.tool,
    inputSchema: operation.inputSchema,
  }));
  checkTools(tools);

  const challenges = [
    await rpc(
      1,
      "initialize",
      {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "aomi-smoke", version: "1" },
      },
      401,
    ),
    await rpc(2, "tools/list", {}, 401),
    await rpc(
      3,
      "tools/call",
      { name: "aomi_wallet", arguments: { action: "policy" } },
      401,
    ),
  ];
  const metadata = endpoint + ".well-known/oauth-protected-resource";
  for (const challenge of challenges) {
    const auth = challenge.headers.get("www-authenticate") ?? "";
    assert.match(auth, /^Bearer /i);
    assert.ok(
      auth.includes(`resource_metadata="${metadata}"`),
      "Missing resource discovery link",
    );
  }
  async function discover(url) {
    const response = await fetch(url, options);
    assert.equal(
      response.status,
      200,
      `Discovery at ${url} returned HTTP ${response.status}`,
    );
    return response.json();
  }
  const resource = await discover(metadata);
  assert.equal(resource.resource, endpoint);
  assert.ok(resource.authorization_servers.includes(issuer));
  const discovery = new URL(
    "/.well-known/oauth-authorization-server/api/auth",
    issuer,
  );
  const server = await discover(discovery);
  assert.equal(server.issuer, issuer);
  for (const key of ["authorization_endpoint", "token_endpoint"]) {
    assert.equal(new URL(server[key]).origin, new URL(issuer).origin);
  }
  assert.ok(server.code_challenge_methods_supported.includes("S256"));
  for (const grant of ["authorization_code", "refresh_token"]) {
    assert.ok(
      server.grant_types_supported.includes(grant),
      `Missing OAuth grant ${grant}`,
    );
  }
  console.log(
    `Staging MCP passed. ${tools.length} contract tools, sign-in challenges and OAuth discovery verified.`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await smoke();
