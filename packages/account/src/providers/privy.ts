import { importSPKI, jwtVerify } from "jose";
import { z } from "zod";
import type { VerifiedPrivyToken, WalletFamily } from "../types";
import type { WidgetProviderDescriptor } from "./descriptor";
import {
  privyTokenWalletAttestations,
  validWalletAddress,
  type AttestedWallet,
} from "./wallet-attestation";
import { readAccountAuthEnv } from "../better-auth/env";

type PrivyClaims = {
  sub?: string;
  sid?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  email?: string;
  email_verified?: boolean;
  linked_accounts?: unknown[] | string;
  linkedAccounts?: unknown[] | string;
  [key: string]: unknown;
};

const PRIVY_WALLETS_URL = "https://api.privy.io/v1/wallets";
const PRIVY_USER_BY_CUSTOM_AUTH_URL =
  "https://api.privy.io/v1/users/custom_auth/id";

export const privyWidgetDescriptor: WidgetProviderDescriptor = {
  id: "privy",
  acceptsIdentity: ({ issuerEnvironment, tenantId }) =>
    issuerEnvironment === "privy:prod" &&
    tenantId === readAccountAuthEnv().privyAppId,
  credentialSchema: z.object({
    provider: z.literal("privy"),
    environment: z.string().trim().min(1),
    provider_token: z.string().min(1),
    key_id: z.string().trim().min(1).optional(),
  }),
  policy: {
    widgetEnabled: true,
  },
  verifyWidgetCredential: async ({ environment, providerToken }) => {
    const normalizedEnvironment = environment.trim().toLowerCase();
    if (
      normalizedEnvironment !== "prod" &&
      normalizedEnvironment !== "privy:prod"
    ) {
      throw new Error("invalid_provider_environment");
    }
    const env = readAccountAuthEnv();
    if (!env.privyAppId) throw new Error("Privy app id is not configured");
    const token = await verifyPrivyToken({
      token: providerToken,
      tokenKind: "identity_token",
      appId: env.privyAppId,
      accessTokenVerificationKey: env.privyAccessTokenVerificationKey,
      identityTokenVerificationKey: env.privyIdentityTokenVerificationKey,
    });
    return {
      provider: "privy",
      issuerEnvironment: "privy:prod",
      tenantId: token.audience,
      subject: token.subject,
      expiresAt: token.expiresAt,
      email: token.email
        ? { value: token.email, verified: Boolean(token.emailVerified) }
        : undefined,
      // Privy's `GET /v1/wallets` is authoritative where it has the data, but
      // it does not return every wallet created through the client SDK — which
      // is every Telegram Mini App user. Discarding the token's own attestation
      // therefore left the widget exchange with a single source that can answer
      // "no wallets" for a user who plainly has one, and a
      // `provider_hosted_wallet_missing` 422 was the only thing anyone saw.
      //
      // These rows are not a client claim: they come from a JWT signed by
      // Privy, under the same audience as the `sub` bound here, and only
      // Privy-custodied embedded wallets survive the filter — a merely
      // connected external wallet cannot back hosted signing and is dropped.
      // This is what the native credential path has always done.
      walletAttestations: privyTokenWalletAttestations(token.linkedAccounts),
      metadata: {
        sessionId: token.sessionId,
        displayLabel: token.displayLabel,
      },
    };
  },
};

export interface VerifiedPrivyAccessToken {
  userId: string;
  sessionId: string;
  expiration: number;
}

export interface PrivyAccessTokenVerifierConfig {
  appId: string;
  jwtVerificationKey: string;
}

export type VerifyPrivyAccessToken = (
  accessToken: string,
) => Promise<VerifiedPrivyAccessToken>;

export function createPrivyAccessTokenVerifier(
  config: PrivyAccessTokenVerifierConfig,
): VerifyPrivyAccessToken {
  const verificationKey = importSPKI(config.jwtVerificationKey, "ES256");

  return async (accessToken: string): Promise<VerifiedPrivyAccessToken> => {
    const { payload } = await jwtVerify(accessToken, await verificationKey, {
      algorithms: ["ES256"],
      audience: config.appId,
      issuer: "privy.io",
    });
    if (
      typeof payload.sub !== "string" ||
      typeof payload.sid !== "string" ||
      typeof payload.exp !== "number"
    ) {
      throw new Error("Privy access token is missing required claims");
    }
    return {
      userId: payload.sub,
      sessionId: payload.sid,
      expiration: payload.exp,
    };
  };
}

export async function verifyPrivyToken(input: {
  token: string;
  tokenKind: "identity_token" | "access_token";
  appId: string;
  accessTokenVerificationKey?: string;
  identityTokenVerificationKey?: string;
}): Promise<VerifiedPrivyToken> {
  if (input.tokenKind === "access_token") {
    if (!input.accessTokenVerificationKey) {
      throw new Error("Privy access-token verification key is not configured");
    }
    const verifier = createPrivyAccessTokenVerifier({
      appId: input.appId,
      jwtVerificationKey: input.accessTokenVerificationKey,
    });
    const access = await verifier(input.token);
    return fromAccessToken(access, input.appId);
  }

  const key =
    input.identityTokenVerificationKey ?? input.accessTokenVerificationKey;
  if (!key) {
    throw new Error("Privy identity-token verification key is not configured");
  }
  const cryptoKey = await importSPKI(key, "ES256");
  const { payload } = await jwtVerify<PrivyClaims>(input.token, cryptoKey, {
    issuer: "privy.io",
    audience: input.appId,
  });
  if (!payload.sub) throw new Error("Privy token is missing sub");
  if (!payload.exp) throw new Error("Privy token is missing exp");
  const linkedAccounts = parseLinkedAccounts(
    payload.linked_accounts ?? payload.linkedAccounts,
  );
  const linkedEmail = findPrivyLinkedEmail(linkedAccounts);
  const displayLabel = findPrivyDisplayLabel(linkedAccounts);
  const email = stringClaim(payload.email) ?? linkedEmail;
  return {
    subject: payload.sub,
    sessionId: payload.sid,
    audience: input.appId,
    issuer: "privy.io",
    expiresAt: payload.exp,
    email,
    emailVerified: Boolean(payload.email_verified || linkedEmail),
    displayLabel: email ?? displayLabel,
    linkedAccounts,
    rawClaims: { ...payload },
  };
}

/** Fetch every wallet Privy attests is owned by `userId` (a verified
 * `did:privy:...`), following the cursor-paginated list endpoint.
 *
 * Filters to currently-custodied wallets only: skips wallets that were
 * imported from or exported to external custody, archived wallets, and
 * unsupported chains. Throws on network / auth failure so callers can
 * distinguish "API down" from "user has no wallets". */
export async function listPrivyWalletsForUser(input: {
  appId: string;
  appSecret: string;
  userId: string;
}): Promise<AttestedWallet[]> {
  const auth = Buffer.from(`${input.appId}:${input.appSecret}`).toString(
    "base64",
  );
  const headers: Record<string, string> = {
    Authorization: `Basic ${auth}`,
    "privy-app-id": input.appId,
  };

  // Share one deadline across pages so an outage reaches the account-only
  // fallback before the browser abandons the login.
  const signal = AbortSignal.timeout(5_000);
  const out: AttestedWallet[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const url = new URL(PRIVY_WALLETS_URL);
    url.searchParams.set("user_id", input.userId);
    if (cursor) url.searchParams.set("cursor", cursor);

    const res = await fetch(url, { headers, signal });
    if (!res.ok) {
      throw new Error(
        `privy wallets: list failed (${res.status} ${res.statusText})`,
      );
    }
    const body = (await res.json()) as {
      data?: PrivyWalletRow[];
      next_cursor?: string | null;
    };
    if (!Array.isArray(body.data))
      throw new Error("privy wallets: missing wallet list");

    for (const row of body.data) {
      const attested = normalizePrivyWalletRow(row);
      if (attested) out.push(attested);
    }

    cursor = body.next_cursor ?? undefined;
    if (!cursor) return out;
  }
  throw new Error("privy wallets: incomplete wallet list");
}

/**
 * Resolve the Privy user holding a Custom JWT identity. The authoritative
 * lookup prevents a browser from presenting an email-authenticated identity
 * that never actually linked the Telegram Custom JWT account.
 */
export async function findPrivyUserByCustomAuthId(input: {
  appId: string;
  appSecret: string;
  customUserId: string;
}): Promise<string | null> {
  const auth = Buffer.from(`${input.appId}:${input.appSecret}`).toString(
    "base64",
  );
  const response = await fetch(PRIVY_USER_BY_CUSTOM_AUTH_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
      "privy-app-id": input.appId,
    },
    body: JSON.stringify({ custom_user_id: input.customUserId }),
  });
  if (response.status === 404) {
    // Privy's public API also uses 404 for an unknown custom identity. Do not
    // silently collapse that into "not linked": a typo or API change at this
    // endpoint must be diagnosable instead of looking like an ordinary user
    // choice in the Mini App.
    throw new Error(
      `privy custom auth lookup returned 404 at ${PRIVY_USER_BY_CUSTOM_AUTH_URL}`,
    );
  }
  if (!response.ok) {
    throw new Error(
      `privy custom auth lookup failed (${response.status} ${response.statusText})`,
    );
  }
  const body = (await response.json()) as { id?: unknown };
  return typeof body.id === "string" ? body.id : null;
}

interface PrivyWalletRow {
  id?: string;
  address?: string;
  chain_type?: string;
  owner_id?: string;
  imported_at?: number | null;
  exported_at?: number | null;
  archived_at?: number | null;
}

function normalizePrivyWalletRow(row: PrivyWalletRow): AttestedWallet | null {
  // Ownership is scoped server-side by the `user_id` query param. The response
  // `owner_id` is Privy's internal user-table key, not the DID passed as
  // `user_id`, so it must not be equality-checked against the verified subject.
  if (row.imported_at != null) return null;
  if (row.exported_at != null) return null;
  if (row.archived_at != null) return null;

  const family = privyWalletFamily(row.chain_type);
  if (!family) return null;
  if (!row.id || typeof row.id !== "string") return null;
  if (!validWalletAddress(family, row.address)) return null;

  return {
    provider: "privy",
    providerWalletId: row.id,
    family,
    address: row.address,
    chainScope: null,
  };
}

function privyWalletFamily(chainType: string | undefined): WalletFamily | null {
  switch (chainType) {
    case "ethereum":
      return "evm";
    case "solana":
      return "svm";
    default:
      return null;
  }
}

function fromAccessToken(
  token: VerifiedPrivyAccessToken,
  audience: string,
): VerifiedPrivyToken {
  return {
    subject: token.userId,
    sessionId: token.sessionId,
    audience,
    issuer: "privy.io",
    expiresAt: token.expiration,
    rawClaims: {
      sub: token.userId,
      sid: token.sessionId,
      exp: token.expiration,
      aud: audience,
    },
  };
}

function parseLinkedAccounts(value: unknown): unknown[] | undefined {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string" || value.trim().length === 0) return undefined;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function findPrivyLinkedEmail(
  linkedAccounts: readonly unknown[] | undefined,
): string | undefined {
  if (!linkedAccounts) return undefined;
  for (const account of linkedAccounts) {
    if (!account || typeof account !== "object") continue;
    const record = account as Record<string, unknown>;
    for (const field of ["email", "address", "emailAddress"]) {
      const value = stringClaim(record[field]);
      if (value && looksLikeEmail(value)) return value;
    }
  }
  return undefined;
}

function findPrivyDisplayLabel(
  linkedAccounts: readonly unknown[] | undefined,
): string | undefined {
  return findPrivyLinkedField(linkedAccounts, [
    "username",
    "name",
    "displayName",
    "firstName",
    "number",
  ]);
}

function findPrivyLinkedField(
  linkedAccounts: readonly unknown[] | undefined,
  fields: readonly string[],
): string | undefined {
  if (!linkedAccounts) return undefined;
  for (const account of linkedAccounts) {
    if (!account || typeof account !== "object") continue;
    const record = account as Record<string, unknown>;
    for (const field of fields) {
      const value = stringClaim(record[field]);
      if (value) return value;
    }
  }
  return undefined;
}

function stringClaim(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value
    : undefined;
}

function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
