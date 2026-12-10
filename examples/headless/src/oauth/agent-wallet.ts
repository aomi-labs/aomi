// One agent wallet for one agent, end to end over device OAuth:
// sign in, find or create the wallet, show where to fund it, start a thread
// on it and send one message. A trade the turn stages waits for the owner on
// Aomi unless the owner set this connection to Instant on the wallet.
import { homedir } from "node:os";
import { join } from "node:path";

import { Aomi, oauth, type AomiAgentWallet } from "@aomi-labs/client";

import { createJsonFileGrantStore } from "./grant-stores";

const baseUrl = process.env.AOMI_BASE_URL?.trim() || "https://aomi.chat";
const clientId = process.env.AOMI_OAUTH_CLIENT_ID?.trim();
if (!clientId) {
  throw new Error(
    "Set AOMI_OAUTH_CLIENT_ID to a public device client for the /v1/agent resource " +
      `with aomi:act (POST ${baseUrl}/api/auth/oauth2/register; see packages/client/README.md).`,
  );
}
const walletName =
  process.env.AOMI_AGENT_WALLET_NAME?.trim() || "Example agent";
// Read-only by default. Ask for a trade to see the approval path.
const prompt =
  process.env.AOMI_PROMPT?.trim() ||
  "What can this wallet hold, and what is on it now?";

const aomi = new Aomi({
  baseUrl,
  auth: oauth({
    clientId,
    store: createJsonFileGrantStore(
      process.env.AOMI_OAUTH_STORE_PATH?.trim() ||
        join(homedir(), ".config", "aomi", "oauth-grants.json"),
    ),
    onVerification({ verificationUriComplete, verificationUri, userCode }) {
      console.log(
        `Open ${verificationUriComplete ?? verificationUri} and confirm code ${userCode}`,
      );
    },
  }),
});
await aomi.auth.login({ for: "agent" });

// 1. Find this agent's wallet, or make it. A real integration picks the id
//    first, stores it next to its agent and passes it to create, so a retry
//    answers the same wallet.
const { wallets } = await aomi.account.wallets.agentWallets();
let wallet: AomiAgentWallet | undefined = wallets.find(
  (entry) => entry.name === walletName && entry.archived_at === null,
);
if (!wallet) {
  wallet = await aomi.account.wallets.createAgentWallet({ name: walletName });
  console.log(`Created agent wallet ${wallet.id}`);
}

// 2. Where to fund it. A Solana key with on-chain limits takes deposits at its
//    operating address.
for (const key of wallet.addresses)
  console.log(
    `${key.family} deposit address: ${key.operating_address ?? key.address}`,
  );
const firstKey = wallet.addresses[0];
if (firstKey) {
  const { networks } = await aomi.account.wallets.balance(firstKey.wallet_id);
  for (const network of networks.filter((entry) => entry.assets.length))
    console.log(
      `${network.name}: ${network.assets.map((asset) => `${asset.amount} ${asset.symbol}`).join(", ")}`,
    );
}

// 3. A new thread on the wallet's keys. To move a thread that already exists,
//    use aomi.account.wallets.use(wallet, { thread: id }).
const thread = aomi.agent.thread(undefined, { wallet });
const turn = await thread.send(prompt);
console.log(`\n${turn.reply}`);

// 4. What the turn left to sign. In the default ask mode the owner approves on
//    Aomi and this process only waits. With "Ask in <your app>" it could call
//    commit.approve() instead, which needs aomi:execute.
for (const commit of turn.commits) {
  const { state, approval } = commit.view;
  console.log(
    `Commit ${commit.ref}: ${state}` +
      (approval?.state === "pending"
        ? `, waiting for approval until ${new Date(approval.expires_at * 1000).toISOString()}`
        : ""),
  );
}
if (turn.commits.length && process.env.AOMI_WAIT === "1")
  for (const commit of turn.commits) {
    const settled = await commit.settled();
    console.log(
      `Commit ${commit.ref}: ${settled.state} ${settled.transaction_url ?? ""}`,
    );
  }
console.log(
  `\nThread ${turn.threadId} trades from "${wallet.name}" (${wallet.id}).`,
);
