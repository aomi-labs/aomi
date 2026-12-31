import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { noteCreatedAccount } from "../analytics";
import { getPool } from "./pool";
import {
  IDENTITY_SCOPES,
  type AccountWallet,
  type AomiAccountResponse,
  type AomiUserId,
  type AuthIdentityProvider,
  type DbAomiAuthIdentity,
  type DbAomiUser,
  type DbAomiWallet,
  type LinkedAuthAccount,
  type LinkedVia,
  type SignalRef,
  type WalletFamily,
  type WalletKind,
} from "../types";
import { getWidgetProvider } from "../providers";
import { IdentityConflictError } from "../service/identity-conflict";
import { normalizeWalletAddress } from "../service/wallet-normalization";

type Db = Pool | PoolClient;
type Row = Record<string, unknown>;

const BETTER_AUTH_PROVIDER = "betterauth";

export async function runAomiAuthSchema(_db: Db = getPool()): Promise<void> {
  // AUTH-001: account-link state lives in the backend canonical schema
  // (`users`, `auth_providers`, `public_keys`). BetterAuth creates its own
  // session tables; db-master/product-mono migrations create the canonical graph.
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  db: Pool = getPool(),
): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

export async function findAomiUserById(
  userId: AomiUserId,
  db: Db = getPool(),
): Promise<DbAomiUser | null> {
  const result = await db.query(
    `select * from users
      where id = $1 and coalesce(status, 'active') = 'active'
      limit 1`,
    [userId],
  );
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

export async function createAomiUser(input: {
  userId?: AomiUserId;
  email?: string | null;
  name?: string | null;
  avatarUrl?: string | null;
  displayName?: string | null;
  db?: Db;
}): Promise<DbAomiUser> {
  const db = input.db ?? getPool();
  const userId = input.userId ?? randomUUID();
  const now = nowSeconds();
  const username = await resolveAvailableUsername(
    db,
    input.displayName ?? input.name ?? deriveDisplayName(input.email),
    userId,
  );
  const result = await db.query(
    `insert into users (id, username, created_at, updated_at)
     values ($1, $2, $3, $3)
     on conflict (id) do update set
       username = coalesce(users.username, excluded.username),
       updated_at = excluded.updated_at
     returning *, (xmax = 0) as inserted`,
    [userId, username, now],
  );
  if (result.rows[0]?.inserted === true) noteCreatedAccount(userId);
  return mapUser(result.rows[0]);
}

// `users.username` is a unique column, and the handle we derive from a
// provider's claimed name/email can already be held by another canonical user
// — including a handle a third party seeded first to grief a login. A bare
// insert would then raise 23505 and burn the identity-resolution retry loop
// into a login 500. Pick the first free handle deterministically (the base,
// then `base-<stable suffix>` variants derived from the new user id) so account
// creation never fails on username contention. A rare check-then-insert race
// still surfaces as 23505, which the caller's transaction retry re-runs; the
// re-run sees the handle taken and advances to a suffixed variant.
async function resolveAvailableUsername(
  db: Db,
  base: string | null,
  userId: string,
): Promise<string | null> {
  if (!base) return null;
  if (!(await usernameExists(db, base))) return base;
  const seed = userId.replace(/-/g, "");
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = `${base}-${seed.slice(0, 6 + attempt)}`;
    if (!(await usernameExists(db, candidate))) return candidate;
  }
  return `${base}-${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

async function usernameExists(db: Db, username: string): Promise<boolean> {
  const result = await db.query(
    `select 1 from users where username = $1 limit 1`,
    [username],
  );
  return (result.rowCount ?? result.rows.length) > 0;
}

export async function lockIdentityResolutionKeys(
  keys: readonly string[],
  db: Db,
): Promise<void> {
  for (const key of [...new Set(keys)].sort()) {
    await db.query(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      key,
    ]);
  }
}

export async function listBetterAuthSiwsWallets(
  betterAuthUserId: string,
  db: Db = getPool(),
): Promise<
  Array<{
    betterAuthUserId: string;
    address: string;
    createdAt: Date;
  }>
> {
  try {
    const result = await db.query(
      `select user_id as better_auth_user_id,
              account_id as address,
              created_at
         from ba_accounts
        where user_id = $1
          and provider_id = 'siws'`,
      [betterAuthUserId],
    );
    return result.rows.map((row) => ({
      betterAuthUserId: String(row.better_auth_user_id),
      address: String(row.address),
      createdAt: new Date(row.created_at as string | Date),
    }));
  } catch (error) {
    if (!isMissingRelation(error)) throw error;
    return [];
  }
}

export async function touchAomiUser(
  userId: AomiUserId,
  db: Db = getPool(),
): Promise<void> {
  await db.query("update users set updated_at = $2 where id = $1", [
    userId,
    nowSeconds(),
  ]);
}

export async function logAccountEvent(_input?: {
  userId?: AomiUserId | null;
  actorUserId?: AomiUserId | null;
  eventType: string;
  data?: Record<string, unknown>;
  db?: Db;
}): Promise<void> {
  // There is no canonical account-events table in the backend graph yet.
}

// Stored identities outlive the integrations that issued them. Only current
// human credentials participate in account reads and login-factor decisions.
const WALLET_PROVIDERS = "'siwe', 'siws', 'privy'";
const HUMAN_IDENTITY = `method <> 'agent' and provider in (${WALLET_PROVIDERS}, 'telegram', 'email', 'betterauth', 'better_auth')`;

// Losing an agent_wallet_keys attachment must never turn a managed address
// into an unclaimed login. Recheck under the row lock at every mutation.
const PERSONAL_KEY = `not pk.provider_managed
  and not exists (select 1 from agent_wallet_keys awk where awk.public_key_id = pk.id)
  and not exists (select 1 from auth_providers ap where ap.id = pk.auth_provider_id
    and (ap.method = 'agent' or ap.provider not in (${WALLET_PROVIDERS})))`;

export async function findSignalOwner(
  signal: SignalRef,
  db: Db = getPool(),
): Promise<AomiUserId | null> {
  if (signal.type === "wallet") {
    const result = await db.query(
      `select pk.user_id, (
                ${PERSONAL_KEY} and coalesce(u.status, 'active') = 'active'
              ) as personal
         from public_keys pk
         join users u on u.id = pk.user_id
        where pk.chain_type = $1
          and pk.address = $2
        limit 1`,
      [
        canonicalChainType(signal.family),
        canonicalAddress(signal.family, signal.normalizedAddress),
      ],
    );
    // A reserved key has no merge candidate. Returning null would let
    // callers sign up or rebind the address as a new browser credential.
    if (result.rows[0] && !result.rows[0].personal)
      throw new IdentityConflictError([], "wallet");
    return (result.rows[0]?.user_id as string | undefined) ?? null;
  }
  if (signal.type === "identity") {
    const result = await db.query(
      `select ap.user_id
         from auth_providers ap
         join users u on u.id = ap.user_id
        where ap.provider = $1
          and ap.issuer_environment = $2
          and ap.tenant_id = $3
          and ap.subject = $4
          and ap.method <> 'agent'
          and coalesce(u.status, 'active') = 'active'
        limit 1`,
      [
        canonicalProvider(signal.provider),
        signal.issuerEnvironment,
        signal.tenantId,
        signal.subject,
      ],
    );
    return (result.rows[0]?.user_id as string | undefined) ?? null;
  }
  const result = await db.query(
    `select ap.user_id
       from auth_providers ap
       join users u on u.id = ap.user_id
      where ap.method = 'email'
        and lower(ap.value) = lower($1)
        and ap.verified_at is not null
        and coalesce(u.status, 'active') = 'active'
      limit 1`,
    [signal.email],
  );
  return (result.rows[0]?.user_id as string | undefined) ?? null;
}

export async function countLoginFactors(
  userId: AomiUserId,
  db: Db = getPool(),
): Promise<number> {
  // An email is contact evidence. A login needs an active app identity,
  // a Telegram binding or a personal key matching the browser credential.
  const result = await db.query<{
    provider: string;
    issuer_environment: string;
    tenant_id: string;
  }>(
    `select provider, issuer_environment, tenant_id from auth_providers
      where user_id = $1 and method <> 'agent' and subject is not null
        and (provider = 'telegram' or (verified_at is not null and
          (provider = 'privy' or exists (
            select 1 from public_keys pk where pk.user_id = auth_providers.user_id
              and ((provider = 'siwe' and pk.chain_type = 'evm' and subject = 'eip155:*:' || pk.address)
                or (provider = 'siws' and pk.chain_type = 'svm' and subject = 'solana:*:' || pk.address))
              and ${PERSONAL_KEY}
          ))))`,
    [userId],
  );
  return result.rows.filter((row) => {
    const {
      provider,
      issuer_environment: issuerEnvironment,
      tenant_id: tenantId,
    } = row;
    if (provider === "telegram" || provider === "siwe" || provider === "siws") {
      const expected = IDENTITY_SCOPES[provider];
      return (
        expected.issuerEnvironment === issuerEnvironment &&
        expected.tenantId === tenantId
      );
    }
    return getWidgetProvider(provider)?.acceptsIdentity({
      issuerEnvironment,
      tenantId,
    });
  }).length;
}

export async function upsertAuthIdentity(input: {
  userId: AomiUserId;
  provider: AuthIdentityProvider;
  issuerEnvironment: string;
  tenantId: string;
  subject: string;
  email?: string | null;
  displayLabel?: string | null;
  providerMetadata?: Record<string, unknown>;
  db?: Db;
}): Promise<DbAomiAuthIdentity> {
  const db = input.db ?? getPool();
  const provider = canonicalProvider(input.provider);
  const now = nowSeconds();
  const metadata = {
    ...(input.providerMetadata ?? {}),
    ...(input.displayLabel ? { display_label: input.displayLabel } : {}),
    ...(input.email ? { email: input.email } : {}),
  };
  const method = provider === "email" ? "email" : provider;
  const value =
    provider === "email" ? (input.email ?? input.subject) : input.subject;
  const result = await db.query(
    `insert into auth_providers
       (user_id, provider, issuer_environment, tenant_id, subject, method,
        value, verified_at, is_primary, provider_metadata, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $11)
     on conflict (provider, issuer_environment, tenant_id, subject)
       where subject is not null
     do update set
       value = excluded.value,
       verified_at = coalesce(auth_providers.verified_at, excluded.verified_at),
       is_primary = auth_providers.is_primary or excluded.is_primary,
       provider_metadata = auth_providers.provider_metadata || excluded.provider_metadata,
       updated_at = excluded.updated_at
     where auth_providers.user_id = excluded.user_id and auth_providers.method <> 'agent'
     returning *`,
    [
      input.userId,
      provider,
      input.issuerEnvironment,
      input.tenantId,
      input.subject,
      method,
      value.trim(),
      now,
      provider === BETTER_AUTH_PROVIDER,
      JSON.stringify(metadata),
      now,
    ],
  );
  if (!result.rows[0]) {
    throw new Error("identity_already_linked_to_another_account");
  }
  return mapIdentity(result.rows[0]);
}

export async function upsertEmailIdentity(input: {
  userId: AomiUserId;
  email: string;
  db?: Db;
}): Promise<DbAomiAuthIdentity> {
  return upsertAuthIdentity({
    userId: input.userId,
    provider: "email",
    ...IDENTITY_SCOPES.email,
    subject: input.email.toLowerCase(),
    email: input.email,
    db: input.db,
  });
}

export async function revokeAuthIdentity(input: {
  userId: AomiUserId;
  provider: AuthIdentityProvider;
  issuerEnvironment: string;
  tenantId: string;
  subject: string;
  db?: Db;
}): Promise<boolean> {
  const db = input.db ?? getPool();
  const identity = await db.query(
    `select id from auth_providers
      where user_id = $1 and provider = $2
        and issuer_environment = $3 and tenant_id = $4 and subject = $5
        and ${HUMAN_IDENTITY}
        and not exists (select 1 from public_keys pk
          where pk.auth_provider_id = auth_providers.id and not (${PERSONAL_KEY}))
      for update`,
    [
      input.userId,
      canonicalProvider(input.provider),
      input.issuerEnvironment,
      input.tenantId,
      input.subject,
    ],
  );
  const identityId = identity.rows[0]?.id;
  if (identityId == null) return false;
  await db.query(
    `delete from public_keys pk where pk.auth_provider_id = $1 and ${PERSONAL_KEY}`,
    [identityId],
  );
  const result = await db.query(
    `delete from auth_providers where id = $1 and user_id = $2 and ${HUMAN_IDENTITY}`,
    [identityId, input.userId],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function clearAomiBetterAuthUserIds(input: {
  userId: AomiUserId;
  betterAuthUserIds: readonly string[];
  db?: Db;
}): Promise<boolean> {
  if (input.betterAuthUserIds.length === 0) return false;
  const db = input.db ?? getPool();
  const result = await db.query(
    `delete from auth_providers
      where user_id = $1
        and provider = any($2::text[])
        and subject = any($3::text[])`,
    [
      input.userId,
      [BETTER_AUTH_PROVIDER, "better_auth"],
      [...input.betterAuthUserIds],
    ],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function upsertWallet(input: {
  userId: AomiUserId;
  family: WalletFamily;
  address: string;
  chainId?: number;
  chainScope?: string | null;
  kind: WalletKind;
  provider?: string | null;
  providerSubject?: string | null;
  providerIssuerEnvironment?: string | null;
  providerTenantId?: string | null;
  providerWalletId?: string | null;
  linkedVia: LinkedVia;
  label?: string | null;
  /** The wallet app the address was linked from, e.g. "Rabby". */
  walletApp?: string | null;
  db?: Db;
}): Promise<DbAomiWallet> {
  const db = input.db ?? getPool();
  const chainType = canonicalChainType(input.family);
  const address = canonicalAddress(input.family, input.address);
  const authProvider = await resolveWalletAuthProvider(input, db);
  const now = nowSeconds();
  const walletMetadata = {
    ...(input.label !== undefined ? { display_label: input.label } : {}),
    ...(input.walletApp ? { wallet_app: input.walletApp } : {}),
  };

  const result = await db.query(
    `insert into public_keys as pk
       (chain_type, address, user_id, auth_provider_id, is_primary,
        authorization_metadata, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7, $7)
     on conflict (chain_type, address)
     do update set
       user_id = excluded.user_id,
       auth_provider_id = excluded.auth_provider_id,
       is_primary = excluded.is_primary,
       -- A name the user already gave this address wins over one sent at link time.
       authorization_metadata =
         pk.authorization_metadata ||
         case
           when coalesce(pk.authorization_metadata->>'display_label', '') = ''
             then $6::jsonb
           else $6::jsonb - 'display_label'
         end,
       updated_at = excluded.updated_at
     where pk.user_id = excluded.user_id and ${PERSONAL_KEY}
       and (pk.auth_provider_id is null or pk.auth_provider_id = excluded.auth_provider_id
         or exists (select 1 from auth_providers ap
           where ap.id = pk.auth_provider_id and ap.provider in ('siwe', 'siws')))
     returning *`,
    [
      chainType,
      address,
      input.userId,
      authProvider?.id ?? null,
      false,
      JSON.stringify(walletMetadata),
      now,
    ],
  );
  if (!result.rows[0]) {
    throw new Error("wallet_already_linked_to_another_account");
  }
  if (input.kind !== "external" && input.family === "evm") {
    const provider = canonicalProvider(input.provider ?? input.linkedVia);
    if (provider !== "siwe") {
      await db.query(
        `delete from auth_providers ap
          where ap.user_id = $1
            and ap.provider = 'siwe'
            and ap.subject = $2
            and not exists (
              select 1 from public_keys pk where pk.auth_provider_id = ap.id
            )`,
        [input.userId, siweSubject(input.address)],
      );
    }
  }
  return mapWallet(
    result.rows[0],
    authProvider?.provider ?? input.provider ?? null,
  );
}

export async function listIdentitiesForUser(
  userId: AomiUserId,
  db: Db = getPool(),
): Promise<DbAomiAuthIdentity[]> {
  const result = await db.query(
    // Agent wallets' identities are internal to signing, never logins.
    `select * from auth_providers
      where user_id = $1 and ${HUMAN_IDENTITY}
      order by is_primary desc, created_at asc`,
    [userId],
  );
  return result.rows.map(mapIdentity);
}

export async function listWalletsForUser(
  userId: AomiUserId,
  db: Db = getPool(),
  identity?: Pick<
    DbAomiAuthIdentity,
    "provider" | "issuerEnvironment" | "tenantId" | "subject"
  >,
): Promise<DbAomiWallet[]> {
  const result = await db.query(
    `select pk.*,
            ap.provider as wallet_provider,
            ap.provider_metadata as wallet_provider_metadata,
            aw.id::text as agent_wallet_id,
            aw.name as agent_wallet_name,
            account.operating_address as agent_wallet_address
       from public_keys pk
       left join auth_providers ap on ap.id = pk.auth_provider_id
       ${AGENT_WALLET_JOIN}
      -- Archived agent wallets and service signers are hidden from every wallet list.
      where pk.user_id = $1 and aw.archived_at is null and aw.delegation is null
        and ${VISIBLE_KEY}
        ${identity ? "and (ap.provider, ap.issuer_environment, ap.tenant_id, ap.subject) = ($2, $3, $4, $5)" : ""}
      order by pk.is_primary desc, pk.created_at asc
      ${identity ? "for update of pk" : ""}`,
    identity
      ? [
          userId,
          identity.provider,
          identity.issuerEnvironment,
          identity.tenantId,
          identity.subject,
        ]
      : [userId],
  );
  return result.rows.map((row) =>
    mapWallet(row, (row.wallet_provider as string | undefined) ?? null),
  );
}

export async function updateAomiUserProfile(input: {
  userId: AomiUserId;
  displayName?: string | null;
  primaryEmail?: string | null;
  avatarUrl?: string | null;
  db?: Db;
}): Promise<DbAomiUser> {
  const db = input.db ?? getPool();
  const result = await db.query(
    `update users
        set username = coalesce($2, username),
            updated_at = $3
      where id = $1
      returning *`,
    [
      input.userId,
      input.displayName ?? input.primaryEmail ?? null,
      nowSeconds(),
    ],
  );
  return mapUser(result.rows[0]);
}

export async function deactivateAomiUser(input: {
  userId: AomiUserId;
  db?: Db;
}): Promise<DbAomiUser | null> {
  const db = input.db ?? getPool();
  const result = await db.query(
    `update users
        set status = 'deactivated', updated_at = $2
      where id = $1 and coalesce(status, 'active') = 'active'
      returning *`,
    [input.userId, nowSeconds()],
  );
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

export async function findAuthIdentityById(
  identityId: string,
  db: Db = getPool(),
): Promise<DbAomiAuthIdentity | null> {
  const result = await db.query(
    `select * from auth_providers where id = $1 and ${HUMAN_IDENTITY} limit 1`,
    [Number(identityId)],
  );
  return result.rows[0] ? mapIdentity(result.rows[0]) : null;
}

export async function updateAuthIdentityLabel(input: {
  userId: AomiUserId;
  identityId: string;
  displayLabel: string | null;
  db?: Db;
}): Promise<DbAomiAuthIdentity | null> {
  const db = input.db ?? getPool();
  const result = await db.query(
    `update auth_providers
        set provider_metadata = provider_metadata || $3::jsonb,
            updated_at = $4
      where id = $1 and user_id = $2 and ${HUMAN_IDENTITY}
      returning *`,
    [
      Number(input.identityId),
      input.userId,
      JSON.stringify({ display_label: input.displayLabel }),
      nowSeconds(),
    ],
  );
  return result.rows[0] ? mapIdentity(result.rows[0]) : null;
}

export async function updateWalletLabel(input: {
  userId: AomiUserId;
  walletId: string;
  label: string | null;
  db?: Db;
}): Promise<DbAomiWallet | null> {
  return mergeWalletMetadata(input, { display_label: input.label });
}

/** Saves the app a wallet signs with, e.g. "Phantom". */
export async function updateWalletApp(input: {
  userId: AomiUserId;
  walletId: string;
  walletApp: string;
  db?: Db;
}): Promise<DbAomiWallet | null> {
  return mergeWalletMetadata(input, { wallet_app: input.walletApp });
}

async function mergeWalletMetadata(
  input: { userId: AomiUserId; walletId: string; db?: Db },
  patch: Record<string, unknown>,
): Promise<DbAomiWallet | null> {
  const db = input.db ?? getPool();
  const result = await db.query(
    `update public_keys pk
        set authorization_metadata = authorization_metadata || $3::jsonb,
            updated_at = $4
      where pk.id = $1 and pk.user_id = $2 and ((${PERSONAL_KEY}) or (
        $3::jsonb ? 'display_label' and exists (
          select 1 from agent_wallet_keys awk
          join agent_wallets aw on aw.id = awk.agent_wallet_id
          where awk.public_key_id = pk.id and aw.archived_at is null
        )))`,
    [Number(input.walletId), input.userId, JSON.stringify(patch), nowSeconds()],
  );
  if (!result.rowCount) return null;
  const wallet = await findWalletById(input.walletId, db);
  if (!wallet || wallet.userId !== input.userId) return null;
  return wallet;
}

export async function revokeWallet(input: {
  userId: AomiUserId;
  walletId: string;
  db?: Db;
}): Promise<boolean> {
  const db = input.db ?? getPool();
  const result = await db.query(
    `delete from public_keys pk where id = $1 and user_id = $2 and ${PERSONAL_KEY}`,
    [Number(input.walletId), input.userId],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function denyAgentWalletsForUser(input: {
  userId: AomiUserId;
  db: Db;
}): Promise<void> {
  await input.db.query(`select id from users where id = $1 for update`, [
    input.userId,
  ]);
  // Match DbPublicKey::authorization_lock_key and advisory_xact_lock exactly.
  // Stable ordering also keeps simultaneous revocations from deadlocking.
  const keys = await input.db.query(
    `select pk.id, pk.chain_type, pk.address from public_keys pk
      join agent_wallet_keys awk on awk.public_key_id = pk.id
     where pk.user_id = $1 order by pk.chain_type, pk.address`,
    [input.userId],
  );
  for (const key of keys.rows) {
    const family = String(key.chain_type).trim().toLowerCase();
    const address = String(key.address).trim();
    const lock = `signing-authorization:${family}:${family === "evm" ? address.toLowerCase() : address}`;
    await input.db.query(
      `select pg_advisory_xact_lock(hashtextextended($1, 0))`,
      [lock],
    );
    await input.db.query(
      `update public_keys set signing_mode = 'denied',
          authorization_version = authorization_version + 1,
          authorization_metadata = coalesce(authorization_metadata, '{}'::jsonb) || jsonb_build_object('reason', 'account_deactivated', 'mode', 'denied', 'at', extract(epoch from now())::bigint),
          updated_at = extract(epoch from now())::bigint where id = $1`,
      [key.id],
    );
    await input.db.query(
      `update signing_delegations set revoked_at = extract(epoch from now())::bigint,
          revocation_reason = 'account_deactivated', updated_at = extract(epoch from now())::bigint
        where public_key_id = $1 and revoked_at is null`,
      [key.id],
    );
  }
  // Pause all and put every connection back on Ask on Aomi.
  await input.db.query(`update users set agents_paused = true where id = $1`, [
    input.userId,
  ]);
  await input.db.query(
    `update wallet_access set lane = 'ask_aomi',
        updated_at = extract(epoch from now())::bigint
      where user_id = $1 and lane <> 'ask_aomi'`,
    [input.userId],
  );
}

export async function revokeAllAuthIdentitiesForUser(input: {
  userId: AomiUserId;
  db?: Db;
}): Promise<number> {
  const db = input.db ?? getPool();
  // Agent wallet keys (and the identities they sign through) stay with the
  // deactivated account: they may hold funds and are never removed.
  await db.query(
    `delete from public_keys pk
      where pk.user_id = $1 and pk.auth_provider_id is not null and ${PERSONAL_KEY}`,
    [input.userId],
  );
  const result = await db.query(
    `delete from auth_providers
      where user_id = $1
        and not exists (
          select 1 from public_keys pk
           where pk.auth_provider_id = auth_providers.id
        )`,
    [input.userId],
  );
  return result.rowCount ?? 0;
}

export async function revokeAllWalletsForUser(input: {
  userId: AomiUserId;
  db?: Db;
}): Promise<number> {
  const db = input.db ?? getPool();
  const result = await db.query(
    `delete from public_keys pk where pk.user_id = $1 and ${PERSONAL_KEY}`,
    [input.userId],
  );
  return result.rowCount ?? 0;
}

export async function findWalletById(
  walletId: string,
  db: Db = getPool(),
): Promise<DbAomiWallet | null> {
  const result = await db.query(
    `select pk.*,
            ap.provider as wallet_provider,
            ap.provider_metadata as wallet_provider_metadata,
            aw.id::text as agent_wallet_id,
            aw.name as agent_wallet_name,
            account.operating_address as agent_wallet_address
       from public_keys pk
       left join auth_providers ap on ap.id = pk.auth_provider_id
       ${AGENT_WALLET_JOIN}
      where pk.id = $1 and ${VISIBLE_KEY}
      limit 1`,
    [Number(walletId)],
  );
  return result.rows[0]
    ? mapWallet(
        result.rows[0],
        (result.rows[0].wallet_provider as string | undefined) ?? null,
      )
    : null;
}

export async function buildAccountResponse(input: {
  user: DbAomiUser;
  session:
    | {
        carrier: "better_auth";
        betterAuthUserId: string;
        expiresAt?: Date | string | number | null;
        fresh?: boolean;
      }
    | {
        carrier: "widget";
        expiresAt: Date | string | number;
        authMethod: string;
      };
  db?: Db;
}): Promise<AomiAccountResponse> {
  const [identities, wallets] = await Promise.all([
    listIdentitiesForUser(input.user.id, input.db),
    listWalletsForUser(input.user.id, input.db),
  ]);
  // A verified email is a separate contact identity in the account graph. Older
  // profiles may have no primary_email even though that identity is linked.
  // Expose it on reads without changing the user's chosen display name.
  const verifiedEmail = identities
    .filter(
      (identity) =>
        identity.provider === "email" && identity.verifiedAt && identity.email,
    )
    .sort(
      (left, right) =>
        left.linkedAt.getTime() - right.linkedAt.getTime() ||
        left.id.localeCompare(right.id),
    )[0]?.email;
  return {
    user: {
      id: input.user.id,
      displayName: input.user.displayName ?? undefined,
      email: input.user.primaryEmail ?? verifiedEmail ?? undefined,
      avatarUrl: input.user.avatarUrl ?? undefined,
    },
    linkedAccounts: identities.map(toLinkedAccount),
    wallets: wallets.map(toAccountWallet),
    session:
      input.session.carrier === "better_auth"
        ? {
            carrier: "better_auth",
            betterAuthUserId: input.session.betterAuthUserId,
            expiresAt: toMillis(input.session.expiresAt),
            fresh: input.session.fresh,
          }
        : {
            carrier: "widget",
            expiresAt: toMillis(input.session.expiresAt) ?? 0,
            authMethod: input.session.authMethod,
          },
  };
}

export async function listBetterAuthSiweWallets(
  betterAuthUserId: string,
  db: Db = getPool(),
): Promise<
  Array<{
    betterAuthUserId: string;
    address: string;
    chainId: number;
    isPrimary: boolean;
    createdAt: Date;
  }>
> {
  try {
    const result = await db.query(
      `select user_id as better_auth_user_id,
              address,
              chain_id,
              is_primary,
              created_at
         from ba_wallet_addresses
        where user_id = $1`,
      [betterAuthUserId],
    );
    return result.rows.map((row) => ({
      betterAuthUserId: String(row.better_auth_user_id),
      address: String(row.address),
      chainId: Number(row.chain_id),
      isPrimary: Boolean(row.is_primary),
      createdAt: new Date(row.created_at as string | Date),
    }));
  } catch (error) {
    if (!isMissingRelation(error)) throw error;
    return [];
  }
}

export async function deleteBetterAuthSiweWallet(input: {
  address: string;
  chainId?: number | null;
  syntheticEmails?: readonly string[];
  db?: Db;
}): Promise<{ deleted: boolean; betterAuthUserIds: string[] }> {
  const db = input.db ?? getPool();
  const betterAuthUserIds = new Set<string>();
  let deletedCount = 0;

  try {
    const result = await db.query(
      `delete from ba_wallet_addresses
        where lower(address) = lower($1)
          and ($2::int is null or chain_id = $2)
        returning user_id as better_auth_user_id`,
      [input.address, input.chainId ?? null],
    );
    deletedCount += result.rowCount ?? 0;
    for (const row of result.rows) {
      betterAuthUserIds.add(String(row.better_auth_user_id));
    }
  } catch (error) {
    if (!isMissingRelation(error)) throw error;
  }

  try {
    const result = await db.query(
      `delete from ba_accounts
        where provider_id = 'siwe'
          and lower(split_part(account_id, ':', 1)) = lower($1)
          and ($2::int is null or split_part(account_id, ':', 2) = $2::text)
        returning user_id as better_auth_user_id`,
      [input.address, input.chainId ?? null],
    );
    deletedCount += result.rowCount ?? 0;
    for (const row of result.rows) {
      betterAuthUserIds.add(String(row.better_auth_user_id));
    }
  } catch (error) {
    if (!isMissingRelation(error)) throw error;
  }

  return {
    deleted: deletedCount > 0,
    betterAuthUserIds: [...betterAuthUserIds],
  };
}

export async function deleteBetterAuthSiwsWallet(input: {
  address: string;
  db?: Db;
}): Promise<{ deleted: boolean; betterAuthUserIds: string[] }> {
  const db = input.db ?? getPool();
  try {
    const result = await db.query(
      `delete from ba_accounts
        where provider_id = 'siws'
          and account_id = $1
        returning user_id as better_auth_user_id`,
      [input.address],
    );
    return {
      deleted: (result.rowCount ?? 0) > 0,
      betterAuthUserIds: result.rows.map((row) =>
        String(row.better_auth_user_id),
      ),
    };
  } catch (error) {
    if (!isMissingRelation(error)) throw error;
    return { deleted: false, betterAuthUserIds: [] };
  }
}

export type AccountMergePreview = {
  name: string | null;
  createdAt: Date;
  chats: number;
  wallets: number;
  creditsMicrousd: number;
  dropped: string[];
};

/** A read-only summary of `sourceUserId`, as merging it into the target would see it. */
export async function previewAccountMerge(input: {
  sourceUserId: AomiUserId;
  targetUserId: AomiUserId;
  db?: Db;
}): Promise<AccountMergePreview | null> {
  const result = await (input.db ?? getPool()).query(
    `select account_merge_preview($1, $2) as preview`,
    [input.sourceUserId, input.targetUserId],
  );
  const preview = asRecord(result.rows[0]?.preview);
  if (!("created_at" in preview)) return null;
  return {
    name: optionalString(preview.name),
    createdAt: secondsToDate(preview.created_at),
    chats: Number(preview.chats ?? 0),
    wallets: Number(preview.wallets ?? 0),
    creditsMicrousd: Number(preview.credits_microusd ?? 0),
    dropped: Array.isArray(preview.dropped) ? preview.dropped.map(String) : [],
  };
}

export async function insertAccountMergeTicket(input: {
  id: string;
  targetUserId: AomiUserId;
  sourceUserId: AomiUserId;
  credential: SignalRef;
  expiresAt: number;
  db?: Db;
}): Promise<void> {
  await (input.db ?? getPool()).query(
    `insert into account_merge_tickets
       (id, target_user_id, source_user_id, credential, created_at, expires_at)
     values ($1, $2, $3, $4::jsonb, $5, $6)`,
    [
      input.id,
      input.targetUserId,
      input.sourceUserId,
      JSON.stringify(input.credential),
      nowSeconds(),
      input.expiresAt,
    ],
  );
}

/** Consume a live ticket minted for `targetUserId`. */
export async function takeAccountMergeTicket(input: {
  id: string;
  targetUserId: AomiUserId;
  db: Db;
}): Promise<{ sourceUserId: AomiUserId; credential: SignalRef } | null> {
  const now = nowSeconds();
  const result = await input.db.query(
    `update account_merge_tickets
        set consumed_at = $3
      where id = $1 and target_user_id = $2
        and consumed_at is null and expires_at > $3
      returning source_user_id, credential`,
    [input.id, input.targetUserId, now],
  );
  const row = result.rows[0];
  return row
    ? {
        sourceUserId: String(row.source_user_id),
        credential: row.credential as SignalRef,
      }
    : null;
}

/** Runs `merge_accounts`; the caller owns the transaction. */
export async function mergeAccountRows(input: {
  sourceUserId: AomiUserId;
  targetUserId: AomiUserId;
  db: PoolClient;
}): Promise<{ chats: number; wallets: number; dropped: string[] }> {
  const result = await input.db.query(
    `select merge_accounts($1, $2) as merged`,
    [input.sourceUserId, input.targetUserId],
  );
  const merged = asRecord(result.rows[0]?.merged);
  return {
    chats: Number(merged.chats ?? 0),
    wallets: Number(merged.wallets ?? 0),
    dropped: Array.isArray(merged.dropped) ? merged.dropped.map(String) : [],
  };
}

/** The Better Auth users that sign in to this account, newest first. */
export async function listBetterAuthUserIds(
  userId: AomiUserId,
  db: Db = getPool(),
): Promise<string[]> {
  const result = await db.query(
    `select subject from auth_providers
      where user_id = $1 and provider = $2 and subject is not null
      order by updated_at desc, id desc`,
    [userId, BETTER_AUTH_PROVIDER],
  );
  return result.rows.map((row) => String(row.subject));
}

export async function deleteBetterAuthSessions(
  betterAuthUserIds: readonly string[],
  db: Db = getPool(),
): Promise<void> {
  if (!betterAuthUserIds.length) return;
  await db.query(`delete from ba_sessions where user_id = any($1::text[])`, [
    [...betterAuthUserIds],
  ]);
}

/** The Better Auth users that resolve to an account, as a SQL subquery on $1. */
const ACCOUNT_BETTER_AUTH_USERS = `select subject from auth_providers
      where user_id = $1 and provider in ('betterauth', 'better_auth')
        and subject is not null`;

/**
 * The OAuth clients that hold a consent or a live refresh token for any of the
 * account's Better Auth users, oldest grant first. `resources` joins the
 * client's bound resources with the ones its grants name.
 */
export async function listOAuthConnections(
  userId: AomiUserId,
  db: Db = getPool(),
): Promise<
  {
    clientId: string;
    name: string | null;
    connectedAt: number;
    resources: string[];
  }[]
> {
  const result = await db.query(
    `with grants as (
       select client_id, created_at, resources from ba_oauth_consents
        where user_id in (${ACCOUNT_BETTER_AUTH_USERS})
       union all
       select client_id, created_at, resources from ba_oauth_refresh_tokens
        where user_id in (${ACCOUNT_BETTER_AUTH_USERS})
          and revoked is null and expires_at > now()
     )
     select c.client_id, c.name,
            extract(epoch from min(g.created_at))::bigint as connected_at,
            array(
              select r.resource_id from ba_oauth_client_resources r
               where r.client_id = c.client_id
              union
              select jsonb_array_elements_text(g2.resources) from grants g2
               where g2.client_id = c.client_id
                 and jsonb_typeof(g2.resources) = 'array'
            ) as resources
       from grants g
       join ba_oauth_clients c on c.client_id = g.client_id
      group by c.client_id, c.name
      order by min(g.created_at), c.client_id`,
    [userId],
  );
  return result.rows.map((row) => ({
    clientId: String(row.client_id),
    name: optionalString(row.name),
    connectedAt: Number(row.connected_at),
    resources: (row.resources as unknown[]).map(String),
  }));
}

/**
 * The account's own connection settings: label, last use, the agent it is
 * locked to, whether it may only Ask, and the agent wallets it may use. Pairs of archived
 * wallets come back marked, so a full replacement keeps them for a restore.
 */
export async function listConnectionSettings(
  userId: AomiUserId,
  db: Db = getPool(),
): Promise<
  {
    key: string;
    label: string | null;
    lastUsedAt: number | null;
    agent: { id: number; name: string; label: string } | null;
    askOnly: boolean;
    wallets: {
      id: string;
      name: string;
      ask_mode: "ask_aomi" | "ask_client" | "instant";
      archived: boolean;
    }[];
  }[]
> {
  const result = await db.query(
    `select c.key, c.label, c.last_used_at, c.ask_only,
            a.id as agent_id, a.publisher || '/' || a.name as agent_name, a.display_name as agent_label,
            coalesce((
              select json_agg(json_build_object(
                       'id', aw.id::text, 'name', aw.name, 'ask_mode', wa.lane,
                       'archived', aw.archived_at is not null)
                     order by aw.created_at, aw.id)
                from wallet_access wa
                join agent_wallets aw on aw.id = wa.agent_wallet_id
               where wa.user_id = c.user_id and wa.connection_key = c.key),
              '[]'::json) as wallets
       from account_connections c
       left join agents a on a.id = c.agent_id
      where c.user_id = $1`,
    [userId],
  );
  return result.rows.map((row) => ({
    key: String(row.key),
    label: optionalString(row.label),
    lastUsedAt: row.last_used_at == null ? null : Number(row.last_used_at),
    agent:
      row.agent_id == null
        ? null
        : {
            id: Number(row.agent_id),
            name: String(row.agent_name),
            label: optionalString(row.agent_label) ?? String(row.agent_name),
          },
    askOnly: row.ask_only === true,
    wallets: (
      row.wallets as {
        id: string;
        name: string;
        ask_mode: string;
        archived: boolean;
      }[]
    ).map(({ id, name, ask_mode, archived }) => ({
      id,
      name,
      ask_mode:
        ask_mode === "ask_client" || ask_mode === "instant"
          ? ask_mode
          : "ask_aomi",
      archived: archived === true,
    })),
  }));
}

/**
 * Remove one OAuth client's consent, refresh tokens and stored access tokens
 * for every Better Auth user of the account. False when it had none.
 */
export async function deleteOAuthConnection(input: {
  userId: AomiUserId;
  clientId: string;
}): Promise<boolean> {
  return withTransaction(async (db) => {
    let deleted = 0;
    for (const table of [
      "ba_oauth_access_tokens",
      "ba_oauth_refresh_tokens",
      "ba_oauth_consents",
    ]) {
      const result = await db.query(
        `delete from ${table}
          where client_id = $2 and user_id in (${ACCOUNT_BETTER_AUTH_USERS})`,
        [input.userId, input.clientId],
      );
      deleted += result.rowCount ?? 0;
    }
    await db.query(
      `delete from account_connections where user_id = $1 and key = 'oauth:' || $2`,
      [input.userId, input.clientId],
    );
    return deleted > 0;
  });
}

/** The account's Telegram sign-in identities (one per Telegram user). */
export async function listTelegramIdentityIds(
  userId: AomiUserId,
  db: Db = getPool(),
): Promise<string[]> {
  const result = await db.query(
    `select id::text from auth_providers
      where user_id = $1 and provider = 'telegram'`,
    [userId],
  );
  return result.rows.map((row) => String(row.id));
}

/**
 * Drop every Telegram bot's label and, by cascade, its wallet ask modes, which
 * then read as the default ask mode.
 */
export async function deleteTelegramConnectionSettings(
  userId: AomiUserId,
  db: Db = getPool(),
): Promise<void> {
  await db.query(
    `delete from account_connections
      where user_id = $1 and starts_with(key, 'telegram:')`,
    [userId],
  );
}

/**
 * The account's Telegram user, the active Telegram bots it has chatted with
 * (a `telegram:bot:<platform bot id>:…` thread), and the bot whose `/link`
 * code last linked it to this account. Null without a Telegram identity.
 */
export async function findTelegramConnection(
  userId: AomiUserId,
  db: Db = getPool(),
): Promise<{
  username: string | null;
  bots: { botId: string; label: string }[];
  linkedFrom: { botId: string; label: string } | null;
  linkedAt: number | null;
} | null> {
  const identity = await db.query(
    `select provider_metadata->>'handle' as handle from auth_providers
      where user_id = $1 and provider = 'telegram'
      order by is_primary desc, updated_at desc, id desc
      limit 1`,
    [userId],
  );
  if (!identity.rows[0]) return null;
  const bots = await db.query(
    `select b.external_bot_id,
            coalesce('@' || nullif(b.platform_username, ''), nullif(b.label, ''),
                     b.external_bot_id) as label
       from channels b
      where b.kind = 'telegram' and b.status = 'active'
        and exists (select 1 from threads t
                     where t.user_id = $1
                       and starts_with(t.id, 'telegram:bot:' || b.external_bot_id || ':'))
      order by b.created_at, b.external_bot_id`,
    [userId],
  );
  // A link code keeps the issuing bot; the confirmed one names this account.
  const link = await db.query(
    `select c.context->>'bot_id' as bot_id, c.consumed_at,
            coalesce('@' || nullif(b.platform_username, ''), nullif(b.label, ''),
                     c.context->>'bot_id') as label
       from account_link_codes c
       left join channels b on b.id = c.context->>'channel_id'
      where c.provider = 'telegram' and c.target_user_id = $1 and c.state = 'linked'
      order by c.consumed_at desc, c.id
      limit 1`,
    [userId],
  );
  const linked = link.rows[0];
  return {
    username: optionalString(identity.rows[0].handle),
    bots: bots.rows.map((row) => ({
      botId: String(row.external_bot_id),
      label: String(row.label),
    })),
    linkedFrom: linked
      ? { botId: String(linked.bot_id), label: String(linked.label) }
      : null,
    linkedAt: linked ? Number(linked.consumed_at) : null,
  };
}

/** A short-lived single-use value in Better Auth's verification table. */
export async function storeVerification(input: {
  identifier: string;
  value: string;
  expiresAt: Date;
  db?: Db;
}): Promise<void> {
  await (input.db ?? getPool()).query(
    `insert into ba_verifications (id, identifier, value, expires_at)
     values ($1, $2, $3, $4)`,
    [randomUUID(), input.identifier, input.value, input.expiresAt],
  );
}

/** Deletes and returns a live verification value; null if missing or expired. */
export async function takeVerification(
  identifier: string,
  db: Db = getPool(),
): Promise<string | null> {
  const result = await db.query(
    `delete from ba_verifications
      where identifier = $1
      returning value, expires_at`,
    [identifier],
  );
  const row = result.rows[0];
  if (!row || new Date(row.expires_at as string | Date) <= new Date()) {
    return null;
  }
  return String(row.value);
}

async function resolveWalletAuthProvider(
  input: {
    userId: AomiUserId;
    family: WalletFamily;
    address: string;
    provider?: string | null;
    providerSubject?: string | null;
    providerIssuerEnvironment?: string | null;
    providerTenantId?: string | null;
    label?: string | null;
    linkedVia: LinkedVia;
  },
  db: Db,
): Promise<{ id: number; provider: string } | null> {
  const provider = canonicalProvider(input.provider ?? input.linkedVia);
  if (!provider || provider === "import" || provider === "observed") {
    return null;
  }
  const subject =
    input.providerSubject ??
    (provider === "siwe" && input.family === "evm"
      ? siweSubject(input.address)
      : provider === "siws" && input.family === "svm"
        ? siwsSubject(input.address)
        : null);
  if (subject) {
    const staticScope =
      provider === "siwe"
        ? IDENTITY_SCOPES.siwe
        : provider === "siws"
          ? IDENTITY_SCOPES.siws
          : null;
    const issuerEnvironment =
      input.providerIssuerEnvironment ?? staticScope?.issuerEnvironment;
    const tenantId = input.providerTenantId ?? staticScope?.tenantId;
    if (!issuerEnvironment || !tenantId) {
      throw new Error(`Provider identity scope is required for ${provider}`);
    }
    const identity = await upsertAuthIdentity({
      userId: input.userId,
      provider,
      issuerEnvironment,
      tenantId,
      subject,
      db,
    });
    return { id: Number(identity.id), provider };
  }
  throw new Error("wallet_identity_subject_required");
}

function mapUser(row: Row): DbAomiUser {
  return {
    id: String(row.id),
    betterAuthUserId: null,
    displayName: optionalString(row.username),
    primaryEmail: undefinedToNull(row.primary_email),
    avatarUrl: null,
    metadata: {},
    deactivatedAt: row.status && row.status !== "active" ? new Date() : null,
    createdAt: secondsToDate(row.created_at),
    updatedAt: secondsToDate(row.updated_at),
  };
}

function mapIdentity(row: Row): DbAomiAuthIdentity {
  const metadata = asRecord(row.provider_metadata);
  const provider = publicProvider(String(row.provider));
  return {
    id: String(row.id),
    userId: String(row.user_id),
    provider,
    issuerEnvironment: String(row.issuer_environment),
    tenantId: String(row.tenant_id),
    subject: String(row.subject ?? row.value ?? ""),
    email: optionalString(metadata.email),
    displayLabel: optionalString(metadata.display_label),
    providerMetadata: metadata,
    verifiedAt: row.verified_at == null ? null : secondsToDate(row.verified_at),
    linkedAt: secondsToDate(row.created_at),
    lastSeenAt: secondsToDate(row.updated_at),
    revokedAt: null,
  };
}

/**
 * An `agent_wallet_keys` row makes a key an agent wallet, under the wallet's
 * own name and address: the key only signs, nothing is ever sent to it. A
 * wallet without an address yet, and unavailable and detached keys, stay out
 * of the account UI.
 */
const AGENT_WALLET_JOIN = `left join agent_wallet_keys awk on awk.public_key_id = pk.id
       left join agent_wallets aw on aw.id = awk.agent_wallet_id
       left join lateral (
         select operating_address from operating_accounts
          where agent_wallet_id = aw.id and chain_family = pk.chain_type
            and kind in ('hybrid_delegator', 'swig') and status <> 'closed'
            and operating_address is not null
          order by id limit 1
       ) account on true`;

const VISIBLE_KEY = `(aw.delegation is not null or account.operating_address is not null or
  (not pk.provider_managed and coalesce(ap.method, '') <> 'agent'
    and (pk.auth_provider_id is null or ap.provider in (${WALLET_PROVIDERS}))))`;

function mapWallet(row: Row, provider: string | null): DbAomiWallet {
  const family = walletFamily(String(row.chain_type));
  const address = String(row.agent_wallet_address ?? row.address);
  const walletMetadata = asRecord(row.authorization_metadata);
  const agent = row.agent_wallet_id != null;
  return {
    id: String(row.id),
    userId: String(row.user_id),
    family,
    address,
    normalizedAddress: normalizeWalletAddress(family, address),
    caip10: null,
    chainScope: null,
    kind: agent
      ? "agent"
      : provider && provider !== "siwe" && provider !== "siws"
        ? "embedded"
        : "external",
    provider: provider ? publicProvider(provider) : null,
    providerWalletId: null,
    linkedVia: provider ? publicProvider(provider) : "import",
    label: agent
      ? optionalString(row.agent_wallet_name)
      : optionalString(walletMetadata.display_label),
    walletApp: optionalString(walletMetadata.wallet_app),
    displayMetadata: walletMetadata,
    verifiedAt: secondsToDate(row.created_at),
    lastSeenAt: secondsToDate(row.updated_at),
    revokedAt: null,
  };
}

function toLinkedAccount(identity: DbAomiAuthIdentity): LinkedAuthAccount {
  return {
    id: identity.id,
    provider: identity.provider,
    issuerEnvironment: identity.issuerEnvironment,
    tenantId: identity.tenantId,
    subject: identity.subject,
    email: identity.email ?? undefined,
    displayLabel: identity.displayLabel ?? undefined,
    linkedAt: identity.linkedAt.getTime(),
    lastSeenAt: identity.lastSeenAt.getTime(),
  };
}

function toAccountWallet(wallet: DbAomiWallet): AccountWallet {
  return {
    id: wallet.id,
    family: wallet.family,
    address: wallet.address,
    kind: wallet.kind,
    provider: wallet.provider ?? undefined,
    providerWalletId: wallet.providerWalletId ?? undefined,
    chainScope: wallet.chainScope ?? undefined,
    linkedVia: wallet.linkedVia,
    label: wallet.label,
    ...(wallet.walletApp ? { walletApp: wallet.walletApp } : {}),
    verifiedAt: wallet.verifiedAt.getTime(),
    lastSeenAt: wallet.lastSeenAt.getTime(),
  };
}

function canonicalProvider(provider: string): string {
  const normalized = provider.trim();
  if (normalized === "better_auth") return BETTER_AUTH_PROVIDER;
  return normalized;
}

function publicProvider(provider: string): AuthIdentityProvider {
  return (
    provider === BETTER_AUTH_PROVIDER ? "better_auth" : provider
  ) as AuthIdentityProvider;
}

function canonicalChainType(family: WalletFamily): string {
  return family === "svm" ? "svm" : "evm";
}

function walletFamily(chainType: string): WalletFamily {
  return chainType.trim().toLowerCase() === "svm" ? "svm" : "evm";
}

function canonicalAddress(family: WalletFamily, address: string): string {
  return normalizeWalletAddress(family, address);
}

function siweSubject(address: string): string {
  return `eip155:*:${normalizeWalletAddress("evm", address)}`;
}

function siwsSubject(address: string): string {
  return `solana:*:${normalizeWalletAddress("svm", address)}`;
}

function deriveDisplayName(email?: string | null): string | null {
  if (!email) return null;
  return email.split("@")[0] || email;
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function toMillis(value?: Date | string | number | null): number | undefined {
  if (value == null) return undefined;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function secondsToDate(value: unknown): Date {
  const seconds = Number(value ?? nowSeconds());
  return new Date(seconds * 1000);
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function undefinedToNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function isMissingRelation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "42P01"
  );
}
