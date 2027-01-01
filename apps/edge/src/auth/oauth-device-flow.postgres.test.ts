// @vitest-environment node
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { EdgeEnv } from "../env";
import { handleRequest } from "../handler";
import {
  authRequests,
  createAuthSchema,
  edgeRoute,
  isLoopbackPostgres,
  origin,
  recordValue,
  requiredString,
  responseCookie,
  restoreEnv,
} from "./oauth-postgres-harness";

const baseDatabaseUrl = process.env.AOMI_AUTH_TEST_DATABASE_URL?.trim();
// Its own database, not a schema in the shared one: other suites introspect
// every schema of the shared database and fail when this one is dropped.
const databaseName = `aomi_oauth_device_${randomUUID().replaceAll("-", "")}`;
const databaseUrl = baseDatabaseUrl
  ? withDatabase(baseDatabaseUrl, databaseName)
  : undefined;
const describePostgres = isLoopbackPostgres(baseDatabaseUrl)
  ? describe
  : describe.skip;
const deviceGrant = "urn:ietf:params:oauth:grant-type:device_code";
const originalDatabaseUrl = process.env.DATABASE_URL;
const originalBetterAuthUrl = process.env.BETTER_AUTH_URL;
/** Account events the edge sent to PostHog. */
const posthogEvents: Array<Record<string, any>> = [];

describePostgres("production Better Auth OAuth device route", () => {
  let pool: ReturnType<typeof import("@aomi-labs/account").getPool>;
  let admin: import("pg").Pool | undefined;
  let route: ReturnType<typeof edgeRoute>;
  const { jsonRequest, formRequest, getRequest } = authRequests(() => route);

  beforeAll(async () => {
    const { Pool } = createRequire(
      createRequire(import.meta.url).resolve(
        "@aomi-labs/account/rate-limits.sql",
      ),
    )("pg") as typeof import("pg");
    admin = new Pool({ connectionString: baseDatabaseUrl });
    await admin.query(`create database "${databaseName}"`);
    process.env.DATABASE_URL = databaseUrl;
    process.env.BETTER_AUTH_URL = origin;
    const account = await import("@aomi-labs/account");
    pool = account.getPool();
    await createAuthSchema(pool);
    route = edgeRoute(async (outbound) => {
      if (outbound.url !== "https://us.i.posthog.com/batch/")
        return fetch(outbound);
      posthogEvents.push(...((await outbound.json()) as { batch: [] }).batch);
      return Response.json({ status: 1 });
    });
  });

  afterAll(async () => {
    try {
      await pool?.end();
      if (admin) {
        // pg Pool.end() removes idle clients before their sockets finish closing.
        // FORCE can terminate those sockets mid-shutdown and emit an unhandled
        // 57P01 error after the tests have passed. Wait for graceful shutdown.
        const databaseAdmin = admin;
        await vi.waitFor(
          async () => {
            const result = await databaseAdmin.query<{ count: number }>(
              "select count(*)::int as count from pg_stat_activity where datname = $1",
              [databaseName],
            );
            expect(result.rows[0].count).toBe(0);
          },
          { timeout: 5_000 },
        );
        await admin.query(`drop database if exists "${databaseName}"`);
      }
    } finally {
      try {
        await admin?.end();
      } finally {
        restoreEnv("DATABASE_URL", originalDatabaseUrl);
        restoreEnv("BETTER_AUTH_URL", originalBetterAuthUrl);
      }
    }
  });

  it.each([
    ["Agent REST", `${origin}/v1/agent`, "aomi:read offline_access"],
    ["Pipeline REST", `${origin}/v1/pipeline`, "aomi:read offline_access"],
  ])("completes DCR through token for %s", async (_name, resource, scope) => {
    const registration = await jsonRequest("/oauth2/register", {
      client_name: `Aomi CLI integration ${randomUUID()}`,
      token_endpoint_auth_method: "none",
      grant_types: [deviceGrant, "refresh_token"],
      resources: [resource],
      scope,
    });
    expect(registration.response.status).toBe(201);
    const clientId = requiredString(registration.body, "client_id");

    const issued = await formRequest("/device/code", {
      client_id: clientId,
      resource,
      scope,
    });
    expect(issued.response.status).toBe(200);
    const deviceCode = requiredString(issued.body, "device_code");
    const userCode = requiredString(issued.body, "user_code");

    const signedIn = await jsonRequest("/guest", {});
    expect(signedIn.response.status).toBe(200);
    const sessionCookie = responseCookie(signedIn.response);
    const user = recordValue(signedIn.body, "user");
    expect(requiredString(user, "id")).not.toBe("");

    const verified = await getRequest(
      `/device?${new URLSearchParams({ user_code: userCode })}`,
      sessionCookie,
    );
    expect(verified.response.status).toBe(200);
    expect(verified.body).toMatchObject({
      user_code: userCode,
      status: "pending",
      client_id: clientId,
      scope,
      resource,
    });

    const approved = await jsonRequest(
      "/device/approve",
      { userCode },
      sessionCookie,
    );
    expect(approved.response.status).toBe(200);
    expect(approved.body).toEqual({ success: true });

    posthogEvents.length = 0;
    const token = await formRequest("/oauth2/token", {
      grant_type: deviceGrant,
      device_code: deviceCode,
      client_id: clientId,
      resource,
    }, { origin, cookie: "aomi-analytics-consent=accepted" });
    expect(token.response.status).toBe(200);
    expect(requiredString(token.body, "access_token")).not.toBe("");
    expect(requiredString(token.body, "refresh_token")).not.toBe("");
    expect(token.body).toMatchObject({
      token_type: "Bearer",
      scope,
    });
    // A device grant is a client's, whatever browser it claims to be.
    expect(posthogEvents).toEqual([]);
  });

  it("uses one device grant for wallet selection, a priced run and commit recovery", async () => {
    // Real OAuth, database and Edge. Only the upstream wallet, execution and chain are fixtures.
    const { Aomi, oauth } = await import("@aomi-labs/client");
    const user = await jsonRequest("/guest", {});
    const cookie = responseCookie(user.response);
    await pool.query("update ba_users set is_anonymous=false where id=$1", [
      requiredString(recordValue(user.body, "user"), "id"),
    ]);
    const wallet = {
      id: randomUUID(),
      name: "Test",
      addresses: [],
      connections: [],
    };
    const id = "bld_" + randomUUID().replaceAll("-", "");
    const digest = "d".repeat(64);
    const commit = {
      commit_id: randomUUID(),
      thread_id: randomUUID(),
      chain_family: "evm",
      chain_ref: "8453",
      version: 1,
      state: "confirmed",
      transaction_id: "local",
    };
    const checkout = "/v1/builds/" + id + "/commit";
    let posts = 0;
    const upstream = async (request: Request) => {
      const path = new URL(request.url).pathname;
      switch (path) {
        case "/v1/account/agent-wallets":
          return Response.json({ wallets: [wallet], pause_all: false });
        case "/v1/run":
          expect(await request.json()).toMatchObject({
            agent_wallet_id: wallet.id,
          });
          return Response.json({
            builds: [
              {
                id,
                digest,
                state: "ready",
                policy: { passes: true },
                signer: { custody: "aomi", yours: true },
                price: { asset: "USDC", amount_atomic: "21000" },
              },
            ],
          });
        case checkout:
          posts++;
          expect(request.headers.get("x-aomi-grant-budget-microusd")).toBe(
            "20000000",
          );
          expect(await request.json()).toEqual({
            digest,
            max_price_atomic: "21000",
          });
          return Response.json({
            build: id,
            digest,
            thread_id: commit.thread_id,
            commits: [commit],
          });
        case "/v1/commits/" + commit.commit_id:
          return Response.json(commit);
        default:
          throw new Error("Unexpected upstream " + path);
      }
    };
    const env = {
      ...process.env,
      NODE_ENV: "development",
      PORTAL_HOSTS: new URL(origin).host,
      PORTAL_UPSTREAM_ORIGIN: "http://pages.invalid",
      API_SERVER_ORIGIN: "https://agent.invalid",
      BACKEND_ORIGINS: "https://backend.invalid",
      EDGE_TOPOLOGY: "default",
      EDGE_SERVICE_PRIVATE_KEY: generateKeyPairSync("ed25519")
        .privateKey.export({ format: "pem", type: "pkcs8" })
        .toString(),
    } as EdgeEnv;
    let approvals = 0;
    const aomi = new Aomi({
      baseUrl: origin,
      apiBaseUrl: "https://api.example",
      auth: oauth({
        onCode: async ({ code }) => {
          approvals++;
          const verification = await getRequest(
            `/device?${new URLSearchParams({ user_code: code })}`,
            cookie,
          );
          expect(verification.response.status).toBe(200);
          const approved = await jsonRequest(
            "/device/approve",
            { userCode: code },
            cookie,
          );
          expect(approved.response.status).toBe(200);
        },
      }),
      fetch: async (input, init) => {
        const request = new Request(input, init);
        const path = new URL(request.url).pathname;
        if (!path.startsWith("/v1/"))
          return request.method === "GET"
            ? route.GET(request)
            : route.POST(request);
        return handleRequest(request, env, upstream);
      },
    });
    const { wallets } = await aomi.account.wallets.agentWallets();
    const trader = aomi.withWallet(wallets[0]!);
    const result = await trader.tx({
      chain: 8453,
      to: "0x" + "1".repeat(40),
      value: "0",
    });
    const build = result.singleBuild();
    const handle = await build.commit({
      payment: { method: "credits", maxPrice: "0.05" },
    });
    try {
      expect((await handle.settled()).state).toBe("confirmed");
      const resumed = await build.commit();
      expect(resumed.ref).toBe(handle.ref);
      resumed.close();
      expect([approvals, posts]).toEqual([1, 1]);
    } finally {
      handle.close();
    }
  }, 20_000);
});

function withDatabase(databaseUrl: string, database: string): string {
  const url = new URL(databaseUrl);
  url.pathname = `/${database}`;
  return url.toString();
}
