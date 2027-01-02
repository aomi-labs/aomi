import {
  type AccountGraphProviderExchangeResponse,
  type AomiAccount,
} from "@aomi-labs/client";
import type { AomiAccountCredential } from "@/wallet/types";
import type { AomiBackendAccountResponse } from "./types";

type SessionClient = Pick<
  AomiAccount,
  "getAccount" | "exchangeProviderCredential"
>;

/**
 * Exchange one provider login, then read the account back. The exchange alone
 * does not prove that the browser kept its cookie or kept the same account.
 * With `linkAccountId` the login joins that account; without it, it starts a
 * new session. Resolves to undefined once `current` says the login is stale.
 */
export async function exchangeProviderSession(
  client: SessionClient,
  credential: AomiAccountCredential,
  {
    subject,
    linkAccountId,
    current,
  }: { subject: string; linkAccountId?: string; current: () => boolean },
): Promise<AomiBackendAccountResponse | "missing" | "changed" | undefined> {
  if (!current()) return;
  const result: AccountGraphProviderExchangeResponse =
    await client.exchangeProviderCredential(
      { ...credential, expectedSubject: subject },
      { newSession: linkAccountId === undefined },
    );
  if (!current()) return;
  if (result.status !== "linked" || !result.account?.user)
    throw new Error("Invalid provider session");
  const verified = await client.getAccount();
  if (!current()) return;
  if (verified.guest || !verified.user) return "missing";
  const same =
    verified.user.id === result.account.user.id &&
    (linkAccountId === undefined || verified.user.id === linkAccountId) &&
    hasLogin(verified, credential.provider, subject);
  return same ? verified : "changed";
}

export const hasLogin = (
  account: AomiBackendAccountResponse,
  provider: string,
  subject?: string,
) =>
  account.linkedAccounts.some(
    (link) =>
      link.provider.toLowerCase() === provider.toLowerCase() &&
      link.subject === subject,
  );
