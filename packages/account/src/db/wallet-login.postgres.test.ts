// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { getMigrations } from "better-auth/db/migration";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { buildSiwsMessage } from "../../../client/src/siws";
import { buildWalletLinkMessage } from "../../../client/src/siwe";

const connectionString = process.env.AOMI_AUTH_TEST_DATABASE_URL;
const databaseName = `aomi_auth_loopback_test_siwe_${randomUUID().replaceAll("-", "")}`;
const enabled = Boolean(
  connectionString && process.env.AOMI_TEST_DATABASE_DISPOSABLE === "1",
);
// skip-reason: Requires an explicitly disposable loopback PostgreSQL database; CI supplies it.
describe.skipIf(!enabled)("canonical wallet login", () => {
  let pool: Pool;
  let admin: Pool;
  let databaseCreated = false;
  let auth: import("../better-auth/auth").Auth;
  let service: typeof import("../service/account-service");
  let merge: typeof import("../service/account-merge");
  let handlers: typeof import("../../../../apps/edge/src/auth/account/handlers");
  const origin = "http://localhost:3999";
  beforeAll(async () => {
    const url = new URL(connectionString!);
    if (
      !/^(localhost|127\.0\.0\.1)$/.test(url.hostname) ||
      !url.pathname.startsWith("/aomi_auth_loopback_test")
    ) {
      throw new Error(
        "Wallet login tests require a disposable loopback auth database",
      );
    }
    admin = new Pool({ connectionString });
    await admin.query(`create database "${databaseName}"`);
    databaseCreated = true;
    url.pathname = `/${databaseName}`;
    vi.stubEnv("DATABASE_URL", url.toString());
    vi.stubEnv("BETTER_AUTH_URL", origin);
    vi.stubEnv("AOMI_AUTH_DOMAIN", new URL(origin).host);
    vi.stubEnv("AOMI_AUTH_EMAIL_DOMAIN", "aomi.dev");
    pool = new Pool({ connectionString: url.toString() });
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
    auth = (await import("../better-auth/auth")).createAuth(process.env);
    await (await getMigrations(auth.options)).runMigrations();
    service = await import("../service/account-service");
    merge = await import("../service/account-merge");
    handlers = await import("../../../../apps/edge/src/auth/account/handlers");
  }, 30_000);
  afterAll(async () => {
    await pool?.end();
    if (auth) await (await import("./pool")).getPool().end();
    if (databaseCreated) await admin.query(`drop database "${databaseName}"`);
    await admin?.end();
    vi.unstubAllEnvs();
  });

  async function request(path: string, body: unknown) {
    return auth.handler(
      new Request(`${origin}/api/auth/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify(body),
      }),
    );
  }
  function wallet(family: "evm" | "svm") {
    const evm = privateKeyToAccount(generatePrivateKey());
    const svm = nacl.sign.keyPair();
    const address = family === "evm" ? evm.address : bs58.encode(svm.publicKey);
    const chainId = family === "evm" ? 1 : "solana:mainnet";
    return {
      family,
      address,
      chainId,
      async signMessage(message: string) {
        return family === "evm"
          ? evm.signMessage({ message })
          : Buffer.from(
              nacl.sign.detached(
                new TextEncoder().encode(message),
                svm.secretKey,
              ),
            ).toString("base64");
      },
      async verifyLogin() {
        const nonceResponse = await request(
          `${family === "evm" ? "siwe" : "siws"}/nonce`,
          family === "evm" ? {} : { walletAddress: address, chainId },
        );
        expect(nonceResponse.status).toBe(200);
        const { nonce } = await nonceResponse.json();
        const message =
          family === "evm"
            ? createSiweMessage({
                address: evm.address,
                chainId: 1,
                domain: "localhost:3999",
                uri: origin,
                version: "1",
                nonce,
              })
            : buildSiwsMessage({
                address,
                chainId: "solana:mainnet",
                intent: "sign-in",
                domain: "localhost:3999",
                uri: origin,
                nonce,
                issuedAt: new Date(),
              });
        const signature =
          family === "evm"
            ? await evm.signMessage({ message })
            : Buffer.from(
                nacl.sign.detached(
                  new TextEncoder().encode(message),
                  svm.secretKey,
                ),
              ).toString("base64");
        return request(`${family === "evm" ? "siwe" : "siws"}/verify`, {
          message,
          signature,
          ...(family === "svm" ? { walletAddress: address, chainId } : {}),
        });
      },
      async signIn() {
        const response = await this.verifyLogin();
        expect(response.status).toBe(200);
        const result = await response.json();
        const user = await service.getOrCreateAomiUserForBetterAuthSession({
          betterAuthUserId: result.user.id,
        });
        await service.getAccountResponseForBetterAuthSession({
          betterAuthUserId: result.user.id,
        });
        return { userId: user.id, betterAuthUserId: result.user.id };
      },
    };
  }
  async function link(userId: string, w: ReturnType<typeof wallet>) {
    const { issueWalletLinkNonce } = await import("../service/wallet-linking");
    const nonce = await issueWalletLinkNonce({
      userId,
      family: w.family,
      address: w.address,
      chainId: w.chainId,
    });
    const message =
      w.family === "evm"
        ? buildWalletLinkMessage({
            address: w.address,
            chainId: Number(w.chainId),
            nonce,
            domain: "localhost:3999",
            uri: origin,
          })
        : buildSiwsMessage({
            address: w.address,
            chainId: "solana:mainnet",
            intent: "link",
            nonce,
            domain: "localhost:3999",
            uri: origin,
            issuedAt: new Date(),
          });
    const response = await handlers.linkWallet({
      request: new Request(`${origin}/v1/account/wallets/link`, {
        method: "POST",
        body: JSON.stringify({
          family: w.family,
          address: w.address,
          chainId: w.chainId,
          nonce,
          message,
          signature: await w.signMessage(message),
        }),
      }),
      principal: {
        kind: "widget",
        accountId: userId,
        guest: false,
        expiresAt: Math.floor(Date.now() / 1000) + 300,
        authMethod: "test",
      },
      params: {},
    } as never);
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe("linked");
  }
  it("maps an agent wallet to kind agent, never removes it and never counts it as a login", async () => {
    const w = wallet("evm");
    const owner = await w.signIn();
    const now = Math.floor(Date.now() / 1000);
    const subject = `agent:${randomUUID()}`;
    const identity = await pool.query(
      `insert into auth_providers
         (user_id, provider, issuer_environment, tenant_id, subject, method,
          value, provider_metadata, created_at, updated_at)
       values ($1, 'privy', 'aomi', 'global', $2, 'agent', $2,
               '{"provisioned_by":"agent_wallet_v1"}', $3, $3)
       returning id`,
      [owner.userId, subject, now],
    );
    const agentAddress =
      privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
    const agentKey = await pool.query(
      `insert into public_keys
         (chain_type, address, user_id, auth_provider_id, provider_managed,
          signing_mode, created_at, updated_at)
       values ('evm', $1, $2, $3, true, 'server_auto', $4, $4)
       returning id`,
      [agentAddress, owner.userId, identity.rows[0].id, now],
    );
    const agentId = String(agentKey.rows[0].id);
    const created = await pool.query(
      `insert into agent_wallets (user_id, name, subject, provider, provider_instance, created_at, updated_at)
       values ($1, 'Trading', $2, 'privy', 'fixture-app', $3, $3)
       returning id`,
      [owner.userId, subject, now],
    );
    const agentWalletId = created.rows[0].id;
    await pool.query(
      `insert into agent_wallet_keys
         (agent_wallet_id, chain_type, user_id, public_key_id, resource_id, created_at, updated_at)
       values ($1, 'evm', $2, $3, 'fixture-id', $4, $4)`,
      [agentWalletId, owner.userId, agentId, now],
    );
    const agentWallets = async () =>
      (
        await service.getAccountResponseForBetterAuthSession({
          betterAuthUserId: owner.betterAuthUserId,
        })
      ).wallets.filter((entry) => entry.kind === "agent");

    // Without an address of its own the wallet isn't listed, least of all at
    // its key's.
    expect(await agentWallets()).toEqual([]);
    const walletAddress =
      privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
    await pool.query(
      `insert into operating_accounts
         (user_id, agent_wallet_id, owner_public_key_id, chain_family, chain_ref,
          operating_address, kind, status, first_owner, salt, creation_code)
       select $1, $2, $3, 'evm', chain, $4, 'hybrid_delegator', 'provisioning',
              $5, decode(repeat('00', 32), 'hex'), ''
         from unnest(array['1', '8453']) chain`,
      [owner.userId, agentWalletId, agentId, walletAddress, agentAddress],
    );
    expect(await agentWallets()).toMatchObject([
      { id: agentId, address: walletAddress, label: "Trading" },
    ]);

    // The agent wallet's identity is no login: the SIWE wallet is the last factor.
    const siwe = await pool.query(
      `select id from public_keys where address = $1`,
      [w.address.toLowerCase()],
    );
    expect(
      await service.unlinkWallet({
        userId: owner.userId,
        walletId: String(siwe.rows[0].id),
      }),
    ).toBe("last_factor");
    expect(
      await service.unlinkWallet({ userId: owner.userId, walletId: agentId }),
    ).toBe("agent_wallet");

    const identityId = String(identity.rows[0].id);
    await expect(
      service.unlinkAuthIdentity({ userId: owner.userId, identityId }),
    ).resolves.toBe("not_found");
    await expect(
      service.renameAuthIdentity({
        userId: owner.userId,
        identityId,
        displayLabel: "Login",
      }),
    ).resolves.toBe("not_found");
    await expect(
      service.getOrCreateAomiUserForSiwe({ address: agentAddress, chainId: 1 }),
    ).rejects.toMatchObject({ code: "identity_conflict", owners: [] });

    // An embedded link must supply the verified, scoped login subject.
    const { upsertWallet } = await import("./queries");
    await expect(
      upsertWallet({
        userId: owner.userId,
        family: "evm",
        address: privateKeyToAccount(generatePrivateKey()).address,
        kind: "embedded",
        provider: "privy",
        linkedVia: "privy",
      }),
    ).rejects.toThrow("wallet_identity_subject_required");

    const principal = {
      kind: "widget",
      accountId: owner.userId,
      guest: false,
      expiresAt: now + 300,
      authMethod: "test",
    };
    const removed = await handlers.unlinkAccountWallet({
      request: new Request(`${origin}/v1/account/wallets/w_${agentId}`, {
        method: "DELETE",
      }),
      principal,
      params: { id: `w_${agentId}` },
    } as never);
    expect(removed.status).toBe(409);
    expect(await removed.json()).toEqual({
      error: "agent_wallet_not_removable",
    });

    const rename = (label: string) =>
      handlers.renameAccountWallet({
        request: new Request(`${origin}/v1/account/wallets/w_${agentId}`, {
          method: "PATCH",
          body: JSON.stringify({ label }),
        }),
        principal,
        params: { id: `w_${agentId}` },
      } as never);
    const tooLong = await rename("x".repeat(41));
    expect(tooLong.status).toBe(400);
    expect(await tooLong.json()).toEqual({ error: "label_too_long" });
    expect((await rename("Trading")).status).toBe(200);
    const renamed = await pool.query(
      `select authorization_metadata->>'display_label' as label
         from public_keys where id = $1`,
      [agentId],
    );
    expect(renamed.rows[0].label).toBe("Trading");

    // The app a self-custody wallet signs with follows the user's extension;
    // an agent wallet's is not editable.
    const saveApp = (id: string, walletApp: string) =>
      handlers.renameAccountWallet({
        request: new Request(`${origin}/v1/account/wallets/w_${id}`, {
          method: "PATCH",
          body: JSON.stringify({ walletApp }),
        }),
        principal,
        params: { id: `w_${id}` },
      } as never);
    const siweId = String(siwe.rows[0].id);
    await pool.query(
      `update public_keys set authorization_metadata = authorization_metadata
         || '{"wallet_app":"Rainbow","display_label":"Hot"}'::jsonb where id = $1`,
      [siweId],
    );
    expect((await saveApp(siweId, "Phantom\u0007")).status).toBe(200);
    const saved = await pool.query(
      `select authorization_metadata->>'wallet_app' as app,
              authorization_metadata->>'display_label' as label
         from public_keys where id = $1`,
      [siweId],
    );
    expect(saved.rows[0]).toEqual({ app: "Phantom", label: "Hot" });
    const agentApp = await saveApp(agentId, "Phantom");
    expect(agentApp.status).toBe(409);
    expect(await agentApp.json()).toEqual({ error: "wallet_app_not_editable" });

    await pool.query(
      `insert into signing_delegations(user_id, auth_provider_id, public_key_id, provider, kind, secret_handle)
      values ($1,$2,$3,'privy','agent_delegation',$4)`,
      [
        owner.userId,
        identity.rows[0].id,
        agentId,
        `identity:${identity.rows[0].id}`,
      ],
    );
    await pool.query(
      `insert into account_connections (user_id, key, created_at, updated_at)
       values ($1, 'telegram:77', 1, 1)`,
      [owner.userId],
    );
    await pool.query(
      `insert into wallet_access
         (user_id, connection_key, agent_wallet_id, lane, created_at, updated_at)
       values ($1, 'telegram:77', $2, 'instant', 1, 1)`,
      [owner.userId, agentWalletId],
    );
    // The same key bound to a service must not become a default wallet.
    await pool.query(
      `update agent_wallets set delegation = '{"scope":"service"}' where id = $1`,
      [agentWalletId],
    );
    const scoped = await service.getAccountResponseForBetterAuthSession({
      betterAuthUserId: owner.betterAuthUserId,
    });
    expect(scoped.wallets.map((entry) => entry.id)).toEqual([siweId]);

    // Deleting the account keeps funds but revokes all signing authority.
    await service.deactivateAomiAccount({ userId: owner.userId });
    const kept = await pool.query(
      `select count(*)::int as count from public_keys where id = $1`,
      [agentId],
    );
    expect(kept.rows[0].count).toBe(1);
    const authority = await pool.query(
      `select pk.signing_mode, pk.authorization_version, pk.authorization_metadata
      from public_keys pk where pk.id=$1`,
      [agentId],
    );
    expect(authority.rows[0]).toMatchObject({
      signing_mode: "denied",
      authorization_metadata: { reason: "account_deactivated" },
    });
    expect(Number(authority.rows[0].authorization_version)).toBeGreaterThan(0);
    // Pause all, and every ask mode back on Aomi.
    const paused = await pool.query(
      `select u.agents_paused, wa.lane from users u
         join wallet_access wa on wa.user_id = u.id where u.id = $1`,
      [owner.userId],
    );
    expect(paused.rows).toEqual([{ agents_paused: true, lane: "ask_aomi" }]);
    const grants = await pool.query(
      `select count(*)::int as count from signing_delegations where public_key_id=$1 and revoked_at is null`,
      [agentId],
    );
    expect(grants.rows[0].count).toBe(0);
    const revoked = await pool.query(
      `select revocation_reason from signing_delegations where public_key_id=$1`,
      [agentId],
    );
    expect(revoked.rows).toEqual([
      { revocation_reason: "account_deactivated" },
    ]);
  });

  it("lists an archived wallet's detached agent key nowhere, and keeps it", async () => {
    const owner = await wallet("evm").signIn();
    const provider = async (name: string, method: string) =>
      (
        await pool.query(
          `insert into auth_providers
             (user_id, provider, issuer_environment, tenant_id, subject, method,
              value, created_at, updated_at)
           values ($1, $2, 'test', 'test', $3, $4, $3, 1, 1) returning id`,
          [owner.userId, name, randomUUID(), method],
        )
      ).rows[0].id;
    // The cutover archived the wallet and set its key row's public_key_id to NULL.
    const retired = wallet("evm");
    const retiredIdentity = await provider("retired", "agent");
    const key = await pool.query(
      `insert into public_keys
         (chain_type, address, user_id, auth_provider_id, provider_managed,
          signing_mode, created_at, updated_at)
       values ('evm', $1, $2, $3, true, 'server_auto', 1, 1) returning id`,
      [retired.address.toLowerCase(), owner.userId, retiredIdentity],
    );
    const keyId = String(key.rows[0].id);
    // A retired integration does not count towards the last-factor check.
    const oldLogin = await provider("retired", "retired");
    const wrongApp = await provider("privy", "privy");
    const wrongTenant = await provider("telegram", "telegram");
    await pool.query(
      "update auth_providers set verified_at = 1 where id in ($1, $2, $3)",
      [oldLogin, wrongApp, wrongTenant],
    );
    await expect(retired.verifyLogin()).resolves.toMatchObject({ status: 409 });
    await expect(
      service.upsertVerifiedWallet({
        userId: owner.userId,
        family: "evm",
        address: retired.address,
        kind: "external",
        linkedVia: "siwe",
      }),
    ).rejects.toMatchObject({ code: "identity_conflict", owners: [] });
    await expect(
      service.renameWallet({
        userId: owner.userId,
        walletId: keyId,
        label: "recovered",
      }),
    ).resolves.toBe(false);
    await expect(
      service.unlinkAuthIdentity({
        userId: owner.userId,
        identityId: retiredIdentity,
      }),
    ).resolves.toBe("not_found");

    const { wallets } = await service.getAccountResponseForBetterAuthSession({
      betterAuthUserId: owner.betterAuthUserId,
    });
    expect(wallets).toHaveLength(1);
    expect(wallets[0]).toMatchObject({ kind: "external" });
    const unlink = (walletId: string) =>
      service.unlinkWallet({ userId: owner.userId, walletId });
    expect(await unlink(keyId)).toBe("not_found");
    expect(await unlink(wallets[0]!.id)).toBe("last_factor");

    await service.deactivateAomiAccount({ userId: owner.userId });
    const kept = await pool.query(
      `select id::text from public_keys where user_id = $1`,
      [owner.userId],
    );
    expect(kept.rows).toEqual([{ id: keyId }]);
    await expect(retired.verifyLogin()).resolves.toMatchObject({ status: 409 });
  });

  it("reconciles embedded wallets only within the exact verified login", async () => {
    const owner = await wallet("evm").signIn();
    const sync = (tenantId: string, subject: string, id: number) =>
      service.syncProviderWallets({
        userId: owner.userId,
        provider: "privy",
        issuerEnvironment: "privy:prod",
        tenantId,
        subject,
        attested: [
          {
            family: "evm",
            provider: "privy",
            providerWalletId: String(id),
            address: "0x" + String(id).repeat(40),
            chainScope: null,
          },
        ],
      });
    await sync("a", "first", 1);
    await sync("b", "first", 2);
    await sync("a", "second", 3);
    await sync("a", "first", 4);
    const account = await service.getAccountResponseForBetterAuthSession({
      betterAuthUserId: owner.betterAuthUserId,
    });
    expect(
      account.wallets
        .filter((entry) => entry.kind === "embedded")
        .map((entry) => entry.address)
        .sort(),
    ).toEqual([2, 3, 4].map((id) => "0x" + String(id).repeat(40)));
  });

  for (const family of ["evm", "svm"] as const) {
    it(`${family}: sign in, unlink, sign in creates a new account without duplicate email`, async () => {
      const w = wallet(family);
      const first = await w.signIn();
      await link(first.userId, wallet(family));
      const key = await pool.query(
        `select id from public_keys where address = $1`,
        [family === "evm" ? w.address.toLowerCase() : w.address],
      );
      expect(
        await service.unlinkWallet({
          userId: first.userId,
          walletId: String(key.rows[0].id),
        }),
      ).toBe("revoked");
      const account = await service.getAccountResponseForBetterAuthSession({
        betterAuthUserId: first.betterAuthUserId,
      });
      expect(
        account.wallets.some(
          (k) => k.address.toLowerCase() === w.address.toLowerCase(),
        ),
      ).toBe(false);
      const second = await w.signIn();
      expect(second.userId).not.toBe(first.userId);
      expect(second.betterAuthUserId).not.toBe(first.betterAuthUserId);
    });
    it(`${family}: linked wallet signs into its canonical owner`, async () => {
      const a = await wallet(family).signIn();
      const w = wallet(family);
      await link(a.userId, w);
      expect((await w.signIn()).userId).toBe(a.userId);
    });
    it(`${family}: creates a BA mapping for a canonical-only wallet owner`, async () => {
      const userId = `canonical-only-${randomUUID()}`;
      await pool.query(`insert into users (id, username) values ($1, $1)`, [
        userId,
      ]);
      const w = wallet(family);
      await link(userId, w);
      expect((await w.signIn()).userId).toBe(userId);
    });
    it(`${family}: merged wallet signs into the target`, async () => {
      const a = await wallet(family).signIn();
      const w = wallet(family);
      const b = await w.signIn();
      const offer = await merge.offerAccountMerge({
        targetUserId: a.userId,
        sourceUserId: b.userId,
        credential: {
          type: "wallet",
          family,
          normalizedAddress:
            family === "evm" ? w.address.toLowerCase() : w.address,
          chainScope: null,
        },
      });
      expect(offer).not.toBeNull();
      expect(
        (
          await merge.mergeAccountWithTicket({
            targetUserId: a.userId,
            ticket: offer!.ticket,
          })
        ).status,
      ).toBe("merged");
      expect((await w.signIn()).userId).toBe(a.userId);
    });
    it(`${family}: stale BA rows cannot override canonical ownership or resurrect a removed wallet`, async () => {
      const w = wallet(family);
      const a = await w.signIn();
      await link(a.userId, wallet(family));
      const key = await pool.query(
        `select id from public_keys where address = $1`,
        [family === "evm" ? w.address.toLowerCase() : w.address],
      );
      // Simulate historical drift: canonical removal left the BA credentials behind.
      await pool.query(`delete from public_keys where id = $1`, [
        key.rows[0].id,
      ]);
      await pool.query(
        `delete from auth_providers where provider = $1 and subject = $2`,
        [
          family === "evm" ? "siwe" : "siws",
          `${family === "evm" ? "eip155" : "solana"}:*:${family === "evm" ? w.address.toLowerCase() : w.address}`,
        ],
      );
      await service.getAccountResponseForBetterAuthSession({
        betterAuthUserId: a.betterAuthUserId,
      });
      expect(
        (
          await pool.query(`select 1 from public_keys where address = $1`, [
            family === "evm" ? w.address.toLowerCase() : w.address,
          ])
        ).rowCount,
      ).toBe(0);
      const b = await wallet(family).signIn();
      await link(b.userId, w);
      expect((await w.signIn()).userId).toBe(b.userId);
    });
    it(`${family}: user-controlled embedded sign-in preserves the provider, managed keys fail closed`, async () => {
      const w = wallet(family);
      const a = await w.signIn();
      const key = await pool.query(
        `select id, auth_provider_id from public_keys where address = $1`,
        [family === "evm" ? w.address.toLowerCase() : w.address],
      );
      await pool.query(
        `update auth_providers set provider = 'privy', method = 'privy' where id = $1`,
        [key.rows[0].auth_provider_id],
      );
      await pool.query(
        `update public_keys set signing_mode = 'autonomous', authorization_version = 7 where id = $1`,
        [key.rows[0].id],
      );
      expect((await w.signIn()).userId).toBe(a.userId);
      await pool.query(
        "update public_keys set provider_managed = true where id = $1",
        [key.rows[0].id],
      );
      const refused = await w.verifyLogin();
      expect(refused.status).toBe(409);
      expect(refused.headers.has("set-cookie")).toBe(false);
      const after = await pool.query(
        `select auth_provider_id, provider_managed, signing_mode, authorization_version from public_keys where id = $1`,
        [key.rows[0].id],
      );
      expect(after.rows[0]).toEqual({
        auth_provider_id: key.rows[0].auth_provider_id,
        provider_managed: true,
        signing_mode: "autonomous",
        authorization_version: "7",
      });
    });
    it(`${family}: canonical keys override a stale canonical login identity`, async () => {
      const w = wallet(family);
      const a = await w.signIn();
      const b = await wallet(family).signIn();
      const address = family === "evm" ? w.address.toLowerCase() : w.address;
      const key = await pool.query(
        `select id, auth_provider_id from public_keys where address = $1`,
        [address],
      );
      await pool.query(
        `update public_keys set auth_provider_id = null, user_id = $2 where id = $1`,
        [key.rows[0].id, b.userId],
      );
      expect((await w.signIn()).userId).toBe(b.userId);
      expect(
        (
          await service.getOrCreateAomiUserForBetterAuthSession({
            betterAuthUserId: a.betterAuthUserId,
          })
        ).id,
      ).toBe(a.userId);
    });
    it(`${family}: rejects wrong domains, invalid signatures, and replay without changing ownership`, async () => {
      const w = wallet(family);
      const path = family === "evm" ? "siwe" : "siws";
      const chainId = family === "evm" ? 999999 : "solana:mainnet";
      const proof = async (domain: string, signer = w) => {
        const nonceResponse = await request(
          `${path}/nonce`,
          family === "evm" ? {} : { walletAddress: w.address, chainId },
        );
        const { nonce } = await nonceResponse.json();
        const message =
          family === "evm"
            ? createSiweMessage({
                address: w.address as `0x${string}`,
                chainId: Number(chainId),
                domain,
                uri: origin,
                version: "1",
                nonce,
              })
            : buildSiwsMessage({
                address: w.address,
                chainId: "solana:mainnet",
                intent: "sign-in",
                domain,
                uri: origin,
                nonce,
                issuedAt: new Date(),
              });
        return {
          message,
          signature: await signer.signMessage(message),
          ...(family === "svm" ? { walletAddress: w.address, chainId } : {}),
        };
      };
      expect(
        (await request(`${path}/verify`, await proof("attacker.example")))
          .status,
      ).toBe(401);
      expect(
        (
          await request(
            `${path}/verify`,
            await proof("localhost:3999", wallet(family)),
          )
        ).status,
      ).toBe(401);
      expect(
        (
          await pool.query(`select 1 from public_keys where address = $1`, [
            family === "evm" ? w.address.toLowerCase() : w.address,
          ])
        ).rowCount,
      ).toBe(0);
      const valid = await proof("localhost:3999");
      expect((await request(`${path}/verify`, valid)).status).toBe(200);
      expect((await request(`${path}/verify`, valid)).status).toBe(401);
    });
    it(`${family}: concurrent sign-ins choose one canonical account and one BA mapping`, async () => {
      const w = wallet(family);
      const [a, b] = await Promise.all([w.signIn(), w.signIn()]);
      expect(b).toEqual(a);
    });
    it(`${family}: repairs an orphan deterministic-email BA user`, async () => {
      const w = wallet(family);
      const email =
        family === "evm"
          ? `${w.address.toLowerCase()}@aomi.dev`
          : `svm-${Buffer.from(bs58.decode(w.address)).toString("hex")}@wallet.aomi.invalid`;
      const id = `orphan-${w.address}`;
      await pool.query(
        `insert into ba_users (id, name, email, email_verified, created_at, updated_at, is_anonymous) values ($1, 'orphan', $2, false, now(), now(), false)`,
        [id, email],
      );
      expect((await w.signIn()).betterAuthUserId).toBe(id);
    });
  }
});
