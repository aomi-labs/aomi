import {
  Aomi,
  oauth,
  projectKey,
  type AomiOAuthGrant,
} from "@aomi-labs/client";

const baseUrl = "https://staging.aomi.chat";

export async function preview(sender: string, to: string) {
  const client = new Aomi({ baseUrl });
  const result = await client.tx({ chain: 8453, to, value: "0" }, { sender });
  return result.singleBuild();
}

export async function signedIn(
  clientId: string,
  initial: AomiOAuthGrant[],
  onCode: (prompt: { url: string; code: string }) => void,
  walletId: string,
  program: string,
) {
  const client = new Aomi({
    baseUrl,
    auth: oauth({ clientId, initial, onCode }),
  });
  const { wallets, pause_all } = await client.account.wallets.agentWallets();
  const wallet = wallets.find((w) => w.id === walletId);
  if (!wallet || pause_all) throw new Error("Agent wallet unavailable");
  const trader = client.withWallet(wallet);
  const thread = trader.thread();
  const answer = await thread.send("Which chains do you support?");
  const result = await thread.run({ program });
  return { answer, builds: result.builds };
}

export async function customer(
  key: string,
  sender: string,
  program: string,
  orderId: string,
) {
  const client = new Aomi({ baseUrl, auth: projectKey(key) });
  const result = await client.run({ program, sender, idempotencyKey: orderId });
  return result.singleBuild();
}
