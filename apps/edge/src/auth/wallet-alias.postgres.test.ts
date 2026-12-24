// @vitest-environment node
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { getMigrations } from "better-auth/db/migration";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { createAuth } from "@aomi-labs/account/better-auth";

const connectionString = process.env.AOMI_AUTH_TEST_DATABASE_URL;
const databaseName = `aomi_auth_loopback_test_alias_${randomUUID().replaceAll("-", "")}`;
const enabled = Boolean(
  connectionString && process.env.AOMI_TEST_DATABASE_DISPOSABLE === "1",
);
const origin = "http://localhost:3999";
const alias = "http://localhost:4000";

// skip-reason: Requires an explicitly disposable loopback PostgreSQL database; CI supplies it.
describe.skipIf(!enabled)("Portal wallet domain aliases", () => {
  let pool: ReturnType<typeof import("@aomi-labs/account").getPool>;
  let admin: import("pg").Pool;
  let databaseCreated = false;

  beforeAll(async () => {
    const url = new URL(connectionString!);
    if (
      !/^(localhost|127\.0\.0\.1)$/.test(url.hostname) ||
      !url.pathname.startsWith("/aomi_auth_loopback_test")
    )
      throw new Error(
        "Wallet alias tests require a disposable loopback auth database",
      );
    const { Pool } = createRequire(
      createRequire(import.meta.url).resolve(
        "@aomi-labs/account/rate-limits.sql",
      ),
    )("pg") as typeof import("pg");
    admin = new Pool({ connectionString });
    await admin.query(`create database "${databaseName}"`);
    databaseCreated = true;
    url.pathname = `/${databaseName}`;
    vi.stubEnv("DATABASE_URL", url.toString());
    vi.stubEnv("BETTER_AUTH_URL", origin);
    pool = (await import("@aomi-labs/account")).getPool();
    const fixture = new URL(
      "../../../../tests/fixtures/account-merge/",
      import.meta.url,
    );
    for (const file of [
      "../../e2e/fixtures/canonical-account-schema.sql",
      "schema.sql",
      "20261026060000_account_link.sql",
      "routines.sql",
    ])
      await pool.query(readFileSync(new URL(file, fixture), "utf8"));
    await (
      await getMigrations(createAuth(process.env).options)
    ).runMigrations();
  }, 30_000);

  afterAll(async () => {
    try {
      await pool?.end();
      if (databaseCreated) await admin.query(`drop database "${databaseName}"`);
    } finally {
      await admin?.end();
      vi.unstubAllEnvs();
    }
  });

  const accepted = "aomi-analytics-consent=accepted";

  /** The edge on both hosts, with the account events it sends to PostHog collected. */
  async function edge() {
    const { handleRequest } = await import("../handler");
    const env = {
      NODE_ENV: "test",
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: "wallet-alias-test-secret-at-least-32-bytes",
      PORTAL_HOSTS: `${new URL(origin).host},${new URL(alias).host}`,
      PORTAL_UPSTREAM_ORIGIN: "http://pages.invalid",
      AOMI_TRUSTED_ORIGINS: `${origin},${alias}`,
      POSTHOG_PROJECT_TOKEN: "phc_test",
      API_SERVER_ORIGIN: "https://agent.invalid",
      BACKEND_ORIGINS: "https://backend.invalid",
      EDGE_TOPOLOGY: "default" as const,
      EDGE_SERVICE_PRIVATE_KEY: generateKeyPairSync("ed25519")
        .privateKey.export({ format: "pem", type: "pkcs8" })
        .toString(),
    };
    /** What each agent API call told Backend about the visitor's choice. */
    const consents: Array<string | null> = [];
    // Account events the edge sends to PostHog; every other fetch is real.
    const posthog: Array<Record<string, any>> = [];
    const edgeFetch = async (request: Request) => {
      if (request.url === "https://agent.invalid/v1/agent/chat") {
        consents.push(request.headers.get("x-aomi-analytics-consent"));
        return Response.json({ messages: [] });
      }
      if (request.url !== "https://us.i.posthog.com/batch/") return fetch(request);
      posthog.push(...((await request.json()) as { batch: [] }).batch);
      return Response.json({ status: 1 });
    };
    const call = (
      host: string,
      path: string,
      body?: object,
      cookie?: string,
      headers?: Record<string, string>,
    ) =>
      handleRequest(
        new Request(`${host}${path}`, {
          method: body ? "POST" : "GET",
          headers: {
            origin: host,
            "content-type": "application/json",
            ...(cookie ? { cookie } : {}),
            ...headers,
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
        env,
        edgeFetch,
      );
    const signIn = async (
      host: string,
      signer: ReturnType<typeof privateKeyToAccount>,
      cookie?: string,
    ) => {
      const { nonce } = await (
        await call(host, "/api/auth/siwe/nonce", {}, cookie)
      ).json();
      const message = createSiweMessage({
        address: signer.address,
        chainId: 1,
        version: "1",
        nonce,
        domain: new URL(host).host,
        uri: host,
        issuedAt: new Date(),
      });
      const signature = await signer.signMessage({ message });
      return call(host, "/api/auth/siwe/verify", { message, signature }, cookie);
    };
    return { call, consents, posthog, signIn };
  }

  it("follows the browser's analytics choice from guest to account", async () => {
    const { call, posthog, signIn } = await edge();
    const signer = privateKeyToAccount(generatePrivateKey());
    /** A guest who then signs in with `signer`, sending `consent` throughout. */
    const upgrade = async (consent?: string) => {
      posthog.length = 0;
      const guest = await call(origin, "/api/auth/sign-in/anonymous", {}, consent);
      expect(guest.status).toBe(200);
      const session = guest.headers.get("set-cookie")!.split(";", 1)[0]!;
      // The guest account its first message would create.
      const { user } = await guest.json();
      const { getOrCreateAomiUserForBetterAuthSession } = await import(
        "@aomi-labs/account/account"
      );
      const { id } = await getOrCreateAomiUserForBetterAuthSession({
        betterAuthUserId: user.id,
      });
      const cookie = [session, consent].filter(Boolean).join("; ");
      expect((await signIn(origin, signer, cookie)).status).toBe(200);
      return { guest: id, events: posthog.map(({ event }) => event) };
    };
    // Unanswered and declined look alike: no account, sign-in or merge event.
    expect((await upgrade()).events).toEqual([]);
    expect((await upgrade("aomi-analytics-consent=declined")).events).toEqual([]);
    // Accepted: this guest joins the existing account, and only this guest.
    const { guest, events } = await upgrade(accepted);
    expect(events).toEqual(["$create_alias", "signed_in"]);
    expect(posthog[0]!.properties.alias).toBe(guest);
    expect(posthog[0]!.distinct_id).toBe(posthog[1]!.distinct_id);
  });

  it("keeps one device's choice from the account's other devices and clients", async () => {
    const { call, consents, posthog, signIn } = await edge();
    const signer = privateKeyToAccount(generatePrivateKey());
    const task = (cookie: string, headers?: Record<string, string>) =>
      call(origin, "/v1/agent/chat", { message: "price of ETH?" }, cookie, headers);
    const sessionOf = (response: Response) =>
      response.headers.get("set-cookie")!.split(";", 1)[0]!;

    // The first device accepts, runs a read-only task as a guest, signs in.
    const guest = sessionOf(
      await call(origin, "/api/auth/sign-in/anonymous", {}, accepted),
    );
    expect((await task(`${guest}; ${accepted}`)).status).toBe(200);
    const signedIn = await signIn(origin, signer, `${guest}; ${accepted}`);
    expect(signedIn.status).toBe(200);
    expect((await task(`${sessionOf(signedIn)}; ${accepted}`)).status).toBe(200);
    expect(consents.splice(0)).toEqual(["accepted", "accepted"]);
    const events = posthog.splice(0).map(({ event }) => event);
    expect(events).toContain("signed_in");
    expect(events).toContain("$create_alias");

    // The same account on a device that declined, or never answered.
    for (const choice of ["aomi-analytics-consent=declined", ""]) {
      const other = await signIn(origin, signer, choice);
      expect(other.status).toBe(200);
      expect((await task(`${sessionOf(other)}; ${choice}`)).status).toBe(200);
    }
    expect(consents.splice(0)).toEqual([null, null]);

    // A client holding the session as a bearer, with every browser sign forged.
    const { headers } = await signIn(origin, signer);
    const forged = await task(accepted, {
      authorization: `Bearer ${headers.get("set-auth-token")}`,
      "x-aomi-analytics-consent": "accepted",
    });
    expect(forged.status).toBe(200);
    expect(consents).toEqual([null]);
    expect(posthog).toEqual([]);
  });

  it("binds wallet proofs to each Portal host while retaining the canonical OAuth issuer", async () => {
    const { call, posthog, signIn } = await edge();
    const signer = privateKeyToAccount(generatePrivateKey());
    const userIds: string[] = [];
    // Revisit the canonical host to catch an auth-server cache shared across domains.
    for (const host of [origin, alias, origin]) {
      const signedIn = await signIn(host, signer, accepted);
      expect(signedIn.status, host).toBe(200);
      const { user } = await signedIn.json();
      userIds.push(user.id);
      const cookie = signedIn.headers.get("set-cookie")!.split(";", 1)[0];
      const session = await call(
        host,
        "/api/auth/get-session",
        undefined,
        cookie,
      );
      expect(session.status).toBe(200);
      expect((await session.json()).user.id).toBe(user.id);
    }
    expect(new Set(userIds).size).toBe(1);
    // One account: one sign-up, three sign-ins, each its own deduplicated
    // event, keyed by the canonical account and carrying no wallet address.
    expect(posthog.map((event) => event.event)).toEqual([
      "signed_up",
      "signed_in",
      "signed_in",
      "signed_in",
    ]);
    expect(new Set(posthog.map((event) => event.distinct_id)).size).toBe(1);
    expect(posthog[0]!.distinct_id).not.toBe(userIds[0]);
    expect(new Set(posthog.map((event) => event.uuid)).size).toBe(4);
    for (const event of posthog) {
      expect(event.properties).toMatchObject({ method: "evm_wallet", $ip: null });
      expect(JSON.stringify(event).toLowerCase()).not.toContain(
        signer.address.toLowerCase(),
      );
    }
    const discovery = await call(
      alias,
      "/.well-known/oauth-authorization-server",
    );
    expect((await discovery.json()).issuer).toBe(`${origin}/api/auth`);

    const { nonce } = await (
      await call(alias, "/api/auth/siwe/nonce", {})
    ).json();
    const message = createSiweMessage({
      address: signer.address,
      chainId: 1,
      version: "1",
      nonce,
      domain: "unrelated.invalid",
      uri: alias,
      issuedAt: new Date(),
    });
    const wrongDomain = await call(alias, "/api/auth/siwe/verify", {
      message,
      signature: await signer.signMessage({ message }),
    });
    expect(wrongDomain.status).toBe(401);
  });
});
