// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { EdgeEnv } from "../env";
import { portalContext } from "../portal/context";
import type { FetchLike } from "../kernel/proxy";
import { unifiedMcp } from "./surface";
import { lookupBuild, storeBuild } from "./builds";

vi.mock("../identity", () => ({ edgeService: () => ({ mint: async () => ({ accessToken: "fixture" }) }) }));
const address = "https://mcp.example/";
const limit = { limit: async () => ({ success: true }) };
function setup() {
  const objects = new Map<string, string>();
  const latest = { now: Date.UTC(2026, 10, 30), request: {} as Record<string, any>, headers: new Headers() };
  const env: EdgeEnv = {
    AGENT_MCP_HOST: "mcp.example", BETTER_AUTH_URL: "https://portal.example",
    API_SERVER_ORIGIN: "https://api.example", BETTER_AUTH_SECRET: "fixture-derivation-key",
    MCP_PUBLIC_RATE: limit, MCP_PREPARE_RATE: limit,
    AOMI_MCP_BUILDS: {
      async get(key) {
        const payload = objects.get(key);
        if (payload === undefined) return null;
        const res = new Response(payload);
        return { body: res.body!, text: () => res.text() };
      },
      async put(key, value) { if (typeof value === "string") objects.set(key, value); },
    },
  };
  const request = (name: string, args: Record<string, unknown>, meta = {}) => new Request(address, {
    method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name, arguments: args, _meta: meta } }),
  });
  const fetch: FetchLike = async (req) => {
    latest.headers = req.headers;
    latest.request = (await req.json()) as Record<string, any>;
    const { name, arguments: args } = latest.request.params;
    let output;
    if (name === "aomi_run") output = { family: "evm", commit_ready: false, blockers: ["simulation_did_not_pass", "private-payload"], simulation: { status: "failed", gas_used: "21000", warnings: ["private-payload"] }, value: { tx: "private-payload" }, steps: [{ log: "private-payload" }], build: { transactions: ["private-payload"] }, quote_expires_at: "2026-11-30T00:01:00.000Z" };
    else if (args.view === "execution_package") output = req.headers.has("payment-signature")
      ? { package: "paid outcome", payment_response: Buffer.from('{"success":true}').toString("base64") }
      : { payment_required: Buffer.from('{"x402Version":2,"accepts":[]}').toString("base64") };
    else output = { operation_id: "op_1", price: "100" };
    return Response.json({ jsonrpc: "2.0", id: 3, result: { structuredContent: output, content: [{ type: "text", text: JSON.stringify(output) }] } });
  };
  const ctx = portalContext(new Request(address), env, fetch, undefined, () => latest.now)!;
  return { latest, ctx, call: (name: string, args: Record<string, unknown>, meta = {}) => unifiedMcp(request(name, args, meta), ctx) };
}

describe("public MCP envelopes", () => {
  it("swaps both copies of a Build, confines its handle to the guest capability, and enforces expiry", async () => {
    const { call, latest } = setup();
    const first = (await (await call("aomi_run", { program: "fixture", app: "market", platform: "web", application_id: 42 })).json()).result;
    const { build, run_token } = first.structuredContent;
    expect(build.handle).toMatch(/^b_[0-9a-f]{64}$/);
    expect(JSON.parse(first.content[0].text)).toEqual(first.structuredContent);
    expect(JSON.stringify(first)).not.toContain("private-payload");
    expect(build.quote_expires_at).toBe("2026-11-30T00:01:00.000Z");
    const preview = await (await call("aomi_read", { id: build.handle, view: "preview", run_token })).json();
    expect(preview.result.structuredContent).toEqual({ family: "evm", build, blockers: ["simulation_did_not_pass"], commit_ready: false, step_count: 1, simulation: { status: "failed", gas_used: "21000" } });
    expect(JSON.stringify(preview)).not.toContain("private-payload");
    expect((await call("aomi_read", { id: build.handle, view: "execution_package", run_token })).status).toBe(400);
    expect((await call("aomi_run", { build: build.handle })).status).toBe(404);
    expect((await call("aomi_run", { build: build.handle, run_token: "r_" + "0".repeat(64) })).status).toBe(404);
    expect((await call("aomi_run", { build: { transactions: [] }, run_token })).status).toBe(400);
    expect((await call("aomi_run", { build: build.handle, run_token })).status).toBe(200);
    expect(latest.headers.get("x-aomi-build-application-id")).toBe("42");
    expect(latest.headers.get("x-aomi-build-platform")).toBe("web");
    expect((await call("aomi_run", { build: build.handle, run_token, application_id: 43 })).status).toBe(400);
    expect(latest.request.params.arguments).toEqual({ build: { transactions: ["private-payload"] } });
    latest.now += 86400_000;
    expect((await call("aomi_run", { build: build.handle, run_token })).status).toBe(404);
  });

  it("requires the same audience and account context for an identical Build", async () => {
    const { ctx } = setup();
    const first = await storeBuild(ctx, "account-one/app-a", { transactions: [] }, undefined);
    await expect(lookupBuild(ctx, "account-one/app-b", first.handle)).rejects.toMatchObject({ status: 404 });
    await expect(lookupBuild(ctx, "account-two/app-a", first.handle)).rejects.toMatchObject({ status: 404 });
    await expect(lookupBuild(ctx, "account-one/app-a", first.handle)).resolves.toMatchObject({ build: { transactions: [] } });
  });

  it("translates x402 only for the selected operation's execution package and preserves receipts", async () => {
    const { call, latest } = setup();
    const args = { id: "task", operation_id: "op_2", task_token: "private-test-token" };
    const preview = (await (await call("aomi_read", { ...args, view: "preview" })).json()).result;
    expect(preview.isError).toBeUndefined();
    const challenge = (await (await call("aomi_read", { ...args, view: "execution_package" })).json()).result;
    expect(challenge.isError).toBe(true);
    expect(challenge.structuredContent.x402Version).toBe(2);
    expect(JSON.parse(challenge.content[0].text)).toEqual(challenge.structuredContent);
    const proof = { x402Version: 2, payload: { fixture: true } };
    expect((await call("aomi_read", { ...args, view: "preview" }, { "x402/payment": proof })).status).toBe(400);
    const delivered = (await (await call("aomi_read", { ...args, view: "execution_package" }, { "x402/payment": proof })).json()).result;
    expect(JSON.parse(Buffer.from(latest.headers.get("payment-signature")!, "base64").toString())).toEqual(proof);
    expect(latest.headers.get("x-aomi-task-token")).toBe(args.task_token);
    expect(latest.request.params.arguments.operation_id).toBe("op_2");
    expect(delivered.structuredContent.package).toBe("paid outcome");
    expect(delivered._meta["x402/payment-response"]).toEqual({ success: true });
  });
});
