# @aomi-labs/client

TypeScript client for the Aomi on-chain agent backend. Works in Node.js and browsers.

## Run code or chat with one client

Import `Aomi` from `@aomi-labs/client`. A program returns a value and zero or
more Builds. A chat turn can also propose Builds, or hand back commits
already waiting for approval. Always inspect the result before checkout.

### Sign in and choose an agent wallet

```ts
import { Aomi, oauth } from "@aomi-labs/client";

const aomi = new Aomi({
  auth: oauth({ clientId, onCode, initial: grants, store }),
});
const { wallets, pause_all } = await aomi.account.wallets.agentWallets();
const wallet = wallets.find((w) => w.id === storedWalletId);
if (!wallet || pause_all) throw new Error("Agent wallet unavailable");

const trader = aomi.withWallet(wallet);
const thread = trader.thread();
const turn = await thread.send("Which chains do you support?");
const result = await thread.run({ program });
```

Choose the UUID saved when you created the wallet. A pinned wallet applies to
`chat`, `run`, `call`, `tx` and threads. A conflicting sender or wallet fails.
To switch an existing thread's default, call `aomi.account.wallets.use(wallet,
{ thread: threadId })` outside the pinned client and reopen it.

`aomi.chat(text)` starts a thread and returns a Turn. Iterate `turn.steps()`
for progress (a script's own tools come before it) or await the result for its reply, commits and Builds. Code and
chat share `builds` and `singleBuild()`. The latter throws on zero or many.

### Simulate anonymously

```ts
import { Aomi } from "@aomi-labs/client";

const aomi = new Aomi({ baseUrl: "https://staging.aomi.chat" });
const result = await aomi.tx(
  { chain: 8453, to: "0x000000000000000000000000000000000000dEaD", value: "0" },
  { sender: process.env.SENDER! },
);
const build = result.singleBuild();
console.log(build.effects, build.price, build.actions);
```

Use `aomi.tools.search("swap")` and `aomi.tools.get(name)` to discover tools.
Use `aomi.tools.helpers("svm")` or `aomi.tools.helper("evm.decode")` for local functions.
Pass a descriptor to `aomi.call(tool, args)` for schema validation.
Core stage calls simulate automatically. For a package tool returning staged
steps, supply `{ simulate: "evm" }` or `{ simulate: "svm" }`. With
`aomi.run({ code, sender })`, supply a TypeScript body and simulate all
returned `steps` together in order. For example, after staging `a` and `b`,
use `return await tools.evm_simulate({ steps: [...a.steps, ...b.steps] })`.
For a custom deployment configure
the Portal `baseUrl` and public Build service `apiBaseUrl` together.

Store `build.exportHandle()` in secret storage. An anonymous capability
covers the entire run. `aomi.builds.restore(handle)` checks the origin and
digest. Replay the original inputs with `idempotencyKey` and `replay: handle`.
An anonymous request key alone cannot recover a lost capability.
Share `build.reviewUrl` privately with the intended reviewer only.

### Choose the payer and signing path

| Caller         | Payment for a priced Build                                                                                                   | Authority                                                                |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Anonymous      | Inspect the `PaymentRequired.x402` challenge, then explicitly supply `x402(wallet, { network, asset, payTo })` as the method | Retrieve unsigned transactions or hand off for review                    |
| REST OAuth     | `{ method: "credits", maxPrice: "0.05" }` under a signed grant budget                                                        | Retrieve for an external sender or commit for an eligible managed wallet |
| Server project | `{ method: "project", maxPrice: "0.05" }` within the daily limit                                                             | Retrieve only the project's own Builds for external senders              |

For projects, create a key at `/settings/projects` on the Portal. Keep the
one-time secret server-side and use `new Aomi({ auth: projectKey(key) })`.
Keep each Build bound to the authenticated customer's order. Rotation retains
ownership and daily usage. The separate `apiKey` option is for private Agents.

```ts
const payment = { method: "credits", maxPrice: "0.05" } as const;
// After reviewing the exact digest, effects, sender, network and price:
if (build.actions.retrieve.available) {
  const purchase = await build.retrieve({ payment });
  // Return purchase.transactions to the intended wallet and retain purchase.receipt.
} else if (build.actions.commit.available && approved) {
  const commit = await build.commit({ payment });
  // Follow the wallet's approval policy before waiting for settlement.
  console.log(commit.batch, commit.settlement);
}
```

Prices are decimal USDC strings. Check payment terms independently, including
the network on staging. No other payment method is tried automatically. A
purchase is charged once per Build and digest. After an uncertain response,
read the Build again before retrying. `settled()` follows the complete source
batch. Destination bridge delivery is separate.

The production API is `https://aomi.chat`; pass it as `baseUrl` (the CLI
uses it by default).

## Which credential do I need?

Most integrations need nothing: start as a guest and add a credential only when
a call asks for one.

| Credential      | When you need it                                                  | How to get it                                                                                                                          | How to pass it                                                        |
| --------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| None (guest)    | Default. Guest-safe Agent and Pipeline calls.                     | Nothing to do — the SDK creates an anonymous session on the first request.                                                             | Omit `auth`.                                                          |
| OAuth client ID | A user signs in your CLI, agent, or server process (device flow). | Register a public device client once — see [Register an OAuth client](#register-an-oauth-client). No secret.                           | `auth: oauth({ clientId: process.env.AOMI_OAUTH_CLIENT_ID, onCode })` |
| Agent key       | Only for **private** Agents. Public Agents never need one.        | Get it from the Agent's owner. The Aomi team issues the first key to the owner, who can rotate it with `POST /api/account/agent-keys`. | `apiKey` option, CLI `--api-key`, or `AOMI_API_KEY`.                  |
| Account bearer  | Account-scoped calls (credits, Agent keys, linked identities).    | `aomi login`, or your own signed-in session.                                                                                           | `getAccountBearer`, CLI `--account-bearer`.                           |

If a call fails because of the Agent rather than your credentials, the error
`code` says why: `agent_not_found` (404), `agent_inactive` (409, the owner has not
activated it yet), `origin_not_allowed` (403, the agent does not allow this site), `agent_key_required` (401, private Agent, no key sent), or
`agent_key_not_scoped` (403, the key belongs to a different Agent). These surface
as `AgentApiError` with `agentAccessCode` set.

## Public authorization

With no auth option, `Aomi` creates and reuses an anonymous session for the
guest-safe REST surface. For a signed-in CLI, agent, or server process, configure
OAuth once and let the SDK own exact resources, scopes, refresh, and revocation:

```ts
import { Aomi, oauth } from "@aomi-labs/client";

const aomi = new Aomi({
  baseUrl: "https://aomi.chat",
  auth: oauth({
    clientId: process.env.AOMI_OAUTH_CLIENT_ID!,
    store: myDurableGrantStore,
    onVerification({ verificationUriComplete, verificationUri, userCode }) {
      console.log(
        `Open ${verificationUriComplete ?? verificationUri}: ${userCode}`,
      );
    },
  }),
});

// One /v1 device grant covers chat and code mode.
await aomi.auth.login({ for: "agent" });
console.log(await aomi.auth.status());
await aomi.auth.logout();
```

### Register an OAuth client

Omit `clientId` to register a public device client automatically. To reuse
a registration, supply the public ID returned by this request.

```bash
curl -sX POST https://aomi.chat/api/auth/oauth2/register \
  -H 'content-type: application/json' \
  -d '{
    "client_name": "My Aomi agent",
    "token_endpoint_auth_method": "none",
    "grant_types": ["urn:ietf:params:oauth:grant-type:device_code", "refresh_token"],
    "resources": ["https://aomi.chat/v1"],
    "scope": "aomi:read aomi:act aomi:execute offline_access"
  }'
# => { "client_id": "...", ... }  → export AOMI_OAUTH_CLIENT_ID=<client_id>
```

Use the Portal origin for the environment. The SDK registers one REST
resource (`/v1`) for chat, code mode and account access. The Edge checks the
scopes for each route. Narrower grants are restricted to their own routes.
Store refresh tokens in secret storage. MCP uses a separate audience.

The public MCP resource is `https://mcp.aomi.dev/`. Each of `aomi:read`,
`aomi:act` and `aomi:execute` includes the preceding scopes. Request
`offline_access` for refresh. An agent-locked MCP is
`https://mcp.aomi.dev/<publisher>/<name>` with the same scopes. A deployment
without an MCP host serves them at `https://<portal>/v1/mcp` and
`https://<portal>/v1/mcp/<publisher>/<name>`.
The retired `/v1/agents/<agent>/mcp`, `/api/mcp` and `/api/mcp/direct` paths are not aliases. On the public MCP, the public
tools (`aomi_search`, `run_code`) and the cap tools (`aomi_read`,
`aomi_retrieve` with a Build `cap` argument) need no token. Connecting (`initialize`,
`server/discover`, `tools/list`) needs one, and an agent-locked MCP needs one
for every call. Other tools use Better Auth OAuth with
PKCE and an exact resource audience, and a token without the tool's scope gets
an `insufficient_scope` challenge naming it.

After login, call `aomi_read` with `{"kind":"wallets"}` to check wallet access.
Both this call and REST `GET /v1/account/wallets` use `aomi:read`.
Wallet changes use `aomi_wallet` with `aomi:act` and an explicit `action`
of `create`, `rename`, `archive` or `policy`.

OAuth providers receive the operation's least-privilege scopes and may return
Bearer or DPoP credentials. The client serializes refresh through one mutex,
retries one invalid-token/insufficient-scope response, and performs one DPoP
nonce retry. It never exposes either internal Aomi service bearer.

## Install

```bash
npm install @aomi-labs/client
# or
pnpm add @aomi-labs/client
```

## Quick Start

### Low-level client

Direct typed access to the Agent and Pipeline transports.

```ts
import { AomiClient } from "@aomi-labs/client";

const client = new AomiClient({ baseUrl: "https://aomi.chat" });
const sessions = await client.agent.sessions.list();
console.log(sessions.sessions);
```

### Local signers

Use `chat` and `run` for new proposals. Supplying
`signer` once exposes `aomi.wallet`, derives canonical `UserState`, and
configures durable Commit execution and legacy Action handling from primitive
wallet capabilities. `viemSigner(walletClient)` (`@aomi-labs/client/viem`) and
`solanaSigner(secretKey)` (`@aomi-labs/client/solana`) build them from a local
key.

```ts
import { Aomi } from "@aomi-labs/client";

const aomi = new Aomi({
  baseUrl: "https://aomi.chat",
  signer: {
    evm: {
      address,
      chainId: 1,
      sendCalls: ({ chainId, calls }) => wallet.sendCalls({ chainId, calls }),
      signTransaction: (payload) => wallet.signTransaction(payload),
      broadcastTransaction: (bytes, chainId) =>
        wallet.broadcastTransaction(bytes, chainId),
      signMessage: ({ message }) => wallet.signMessage({ message }),
      signTypedData: ({ typedData }) => wallet.signTypedData(typedData),
      switchChain: (chainId) => wallet.switchChain({ chainId }),
    },
  },
});

const turn = await aomi.chat("Supply 100 USDC to Aave");
console.log(turn.reply, turn.builds, turn.commits);
```

Agent runs talk to `aomi/main` by default. Name another agent by its
`publisher/name` to run the turn as that agent:

```ts
await aomi.agent.run("Summarize this market", {
  target: { agent: "aomi/polymarket" },
});
```

Signed-in clients read the Library and switch packages on or off for their
chats. OAuth clients use `/v1/account/packages` with the account grant. First-party sessions use `/api/account/packages`. Each row carries the effective state for the thread's agent
(`enabled`, `reason`), whether the live release is verified, its capability
envelope, and its secret slots. A person slot reports `ready` or `missing`;
saved values are never returned. Packages the agent lists stay on, so turning
one off fails with HTTP 409.

```ts
const { agent, packages } = await aomi.account.packages.list({ threadId });
const jupiter = packages.find((row) => row.id === "aomi/jupiter")!;

await aomi.account.packages.setSecret(jupiter.package_id, "JUP_KEY", token);
await aomi.account.packages.setChoice(jupiter.package_id, true);
await aomi.account.packages.clearChoice(jupiter.package_id); // back to its default
await aomi.account.packages.clearSecret(jupiter.package_id, "JUP_KEY");

const added = await aomi.account.packages.activate(code); // on when verified
await aomi.account.packages.remove(added.package_id); // and its saved secrets
```

Saved workflows run now or on a schedule. An `oauth()` login needs `aomi:read`
to look and `aomi:act` to change or run them. Anything that signs without
asking (`automatic_signer`) needs the Portal.

```ts
const { workflows } = await aomi.workflows.list({ workflowId: "wf_1a2b" });
const { id, version } = workflows[0];

const job = await aomi.workflows.run(id, { version, inputs: {} });
for await (const run of aomi.workflows.runs.follow(job.id, {
  launched: true,
})) {
  console.log(run.status, run.steps.at(-1)?.label);
  if (runNeedsDecision(run) || run.status === "review") break; // the person's turn
}

const { schedules } = aomi.workflows;
const daily = {
  version,
  inputs: {},
  trigger_at: Math.floor(Date.now() / 1000) + 3600,
  recurrence_seconds: 86_400,
};
const saved = await schedules.create(id, daily);

// Move the first run an hour later, keeping the same schedule.
const updated = await schedules.create(id, {
  ...daily,
  trigger_at: daily.trigger_at + 3600,
  schedule_id: saved.id,
  schedule_version: saved.schedule_version,
});
```

Both writes return a `ScheduleSaved` with `id` and `schedule_version`.
For a later edit, use the version you reviewed in `schedules.get` or
`schedules.list`. The workflow's `version` stays separate.

Portfolio and price reads need no login for a public address. A login adds the
account's own wallet ids (`w_...`) and token choices.

```ts
const stored = await aomi.portfolio.get({ wallets: [address], stored: true });
let latest = stored;
if (!portfolioFresh(stored))
  for await (latest of aomi.portfolio.refresh([address])) render(latest);

const eth = { asset: "eip155:8453/native", span: "30d" } as const;
const { points } = await aomi.portfolio.priceHistory(eth);
```

`refresh` yields snapshots as holdings land; the last one is the result.

What a wallet did, newest first, and one transaction by its hash:

```ts
const page = await aomi.portfolio.transactions({
  wallets: [address],
  kind: "swap",
});
const older = await aomi.portfolio.transactions({
  wallets: [address],
  kind: "swap",
  until: page.next_until,
});
const tx = await aomi.portfolio.transaction({ chain: "eip155:8453", hash });
```

For event-driven Agent integrations, retain the run object:

```ts
const run = aomi.agent.run("Swap half my USDC and supply the rest");
run.on("commit", (commit) => {
  // Review the prepared intent before invoking the connected wallet.
  renderCommit(commit);
});
run.on("action", async (action) => {
  // Historical and off-chain requests still use Actions.
  renderAction(action);
  if (await showApprovalUI(action)) {
    await run.session.actions.execute(action.id);
  } else {
    await run.reject(action.id, "User rejected");
  }
});
run.on("userInput", async ({ id, request, state }) => {
  if (state !== "pending") return;
  const value = await showPrompt(request);
  if (value == null) await run.reject(id, "Cancelled");
  else await run.respond(id, { status: "user_input", value });
});
run.on("completed", console.log);
const result = await run.result();
const session = await aomi.agent.openSession(result.sessionId);
try {
  for (const commit of session.commits.all()) {
    if (commit.action && session.commits.canExecute(commit)) {
      const review = session.commits.review(commit.commit_id);
      if (await showCommitApprovalUI(commit, review)) {
        await session.commits.execute(commit.commit_id);
      } else {
        await session.commits.reject(commit.commit_id);
      }
    }
  }
} finally {
  session.close();
}
```

`AgentRun` emits each increasing commit version once; `result.commits` is its
last snapshot. `openSession` fetches the authoritative session state after a
reconnect. The caller owns and closes that hydrated session. Pass explicit
`commits` capabilities to `new Aomi({ commits })` or per run when a host owns
signing or broadcast separately from `signer`.

Wallet operations are capability based. The SDK only invokes a method the
adapter supplies, and the Commit service verifies signatures and transitions:

| Prepared work              | Wallet capability                                                                                                                                                                               |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EVM transaction Commit     | `evm.signTransaction` signs the prepared nonce, gas, fees, value, and call; `evm.broadcastTransaction` submits signed bytes when the broadcaster is Wallet.                                     |
| EVM browser send           | `evm.preparePreparedTransaction` and `evm.sendPreparedTransaction`, with a durable `CommitRecoveryStore`, record a wallet attempt before submission.                                            |
| SVM transaction Commit     | `svm.signTransaction` signs the prepared base64 transaction; `svm.broadcastTransaction` submits when the broadcaster is Wallet. Venue submission needs an explicit `venueBroadcast` capability. |
| Off-chain signature Action | `evm.signMessage`, `evm.signTypedData`, or `svm.signMessage`, according to the request.                                                                                                         |

### One agent wallet per agent

An integrator that runs several agents for one person can give each agent its
own Aomi agent wallet. An OAuth client holding `aomi:act` (the default sign-in
asks for it) creates, renames and archives agent wallets. Every trade from a
wallet it made waits for the owner's approval on Aomi until the owner sets the
connection Instant during onboarding or in Settings › Connections. Pause,
resume, restore and withdraw stay with the owner's portal session.

```ts
import { Aomi, oauth } from "@aomi-labs/client";

const aomi = new Aomi({ auth: oauth({ clientName: "My agents", onCode }) });

// Once per agent: pick the wallet's id, keep it next to your agent in your
// own database, then create. A retry with the same id answers the same wallet.
const storedWalletId = crypto.randomUUID();
await aomi.account.wallets.createAgentWallet({
  id: storedWalletId,
  name: "Research bot",
});

// Later, find it again by that id.
const { wallets } = await aomi.account.wallets.agentWallets();
const mine = wallets.find((entry) => entry.id === storedWalletId)!;

// A new thread starts on the wallet's EVM and Solana keys and keeps them.
const thread = aomi.agent.thread(undefined, { wallet: mine });
await thread.send("Swap 10 USDC to ETH on Base");

// An existing thread moves over with one call.
await aomi.account.wallets.use(mine, { thread: existingThreadId });
```

To request Instant during onboarding, create the wallet with `askMode: "instant"`
and show the owner the returned link. Use your configured portal origin if you
override the default.

```ts
const wallet = await aomi.account.wallets.createAgentWallet({
  id: storedWalletId,
  name: "Trading bot",
  askMode: "instant",
});
if (wallet.approvalPath) {
  const review = new URL(wallet.approvalPath, "https://aomi.chat");
  // Show review.href to the wallet admin for approval.
}
```

The OAuth connection needs `aomi:act`. Only that connection can gain Instant
on this wallet, and only after the admin approves. Wallet rules still apply.
Creation and the proposal are separate requests. If the proposal fails after
creation, the wallet still exists. Use
`await aomi.account.wallets.requestInstant(storedWalletId)` to get a new
approval path for an existing wallet. A new proposal can replace a pending
agent proposal, so keep the original link while awaiting approval.

The thread's wallet is the one the agent trades from by default. When the
account holds more than one wallet of a family, the agent names the wallet on
each trade from the wallets it can see, which include the account's other
wallets too.

An agent or script signs in with its own key: `auth: wallet(signer)` uses SIWE
for an EVM signer (a viem account) and SIWS for a Solana one
(`solanaSigner(...)`), once per process and again after a 401. The session
proves account ownership only; `signer` is what signs the reviewed Commits.

```ts
import { Aomi, wallet } from "@aomi-labs/client";
import { solanaSigner } from "@aomi-labs/client/solana";

const svm = solanaSigner(process.env.SOLANA_SECRET_KEY!, {
  cluster: "solana:devnet",
});
const aomi = new Aomi({
  baseUrl: "https://aomi.chat",
  auth: wallet(svm), // SIWS on the signer's cluster
  signer: { svm },
});
```

An unattended run without a reachable signer can retain a pending Commit for a
later connected client.

For a widget-style session instead, `createSiweAccountAuthAdapter` or
`createSiwsAccountAuthAdapter` with `createAccountSessionProvider` provide a
required account session to `Aomi`. The runnable
[`wallet-terminal`](../../examples/headless/src/wallet-terminal.ts) shows the
SIWE path with `AOMI_WALLET_AUTH=siwe`, and
[`solana-build`](../../examples/headless/src/solana-build.ts) the SIWS path
from sign-in to a signed Solana Commit.

Solana clusters are `solana:mainnet`, `solana:devnet` and `solana:testnet`
(`SvmCluster`). `normalizeSolanaCluster` maps the older spellings
(`mainnet-beta`, `solana`, bare names) to these; they are accepted for one
more release.

### Portable Pipeline Builds

For local signing with a portable attestation, keep the original simulation
intact. Pass it to the same chain transport that created it, for example
`const result = await aomi.raw.pipeline.svm.commit(build)`. Open the batch
with `aomi.commits.fromPipeline(build, result)` and close it when finished.
Review the wallet request before signing. An expired attestation requires a
fresh simulation.

### Verify before you sign

When Aomi is the execution layer for your own contract, decide what you
approve first, then check that every prepared request matches it before a
local key signs. `ExpectedCalls` decodes each transaction's calldata with your
ABI and compares chain, contract, function, arguments (by ABI encoding, so
`bigint` and address or bytes casing compare exactly as the contract sees
them) and value. It also requires simulation to have passed.

```ts
import {
  Aomi,
  CallVerificationError,
  ExpectedCalls,
  type Wallets,
} from "@aomi-labs/client";
import { createPublicClient, http, parseAbi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

// Supply the expected registry address and bytes32 root from your own order.
const baseUrl = process.env.AOMI_BASE_URL ?? "https://aomi.chat";
const expected = new ExpectedCalls({
  chainId: baseSepolia.id,
  to: registry,
  abi: parseAbi(["function registerRoot(bytes32 root)"]),
  functionName: "registerRoot",
  args: [root],
  // value omitted: the call must send zero ETH
});

const account = privateKeyToAccount(process.env.PRIVATE_KEY as Hex);
const rpc = createPublicClient({ chain: baseSepolia, transport: http() });
const wallet: Wallets = {
  evm: {
    address: account.address,
    chainId: baseSepolia.id,
    // Commit Service hands the wallet its prepared transaction. Check the
    // exact payload once more before the key touches it.
    signTransaction: async (payload) => {
      expected.assert(payload);
      return account.signTransaction({
        chainId: payload.chain_id,
        type: "eip1559",
        to: payload.transaction.to as Hex,
        data: payload.transaction.data as Hex,
        value: BigInt(payload.transaction.value),
        nonce: payload.nonce,
        gas: BigInt(payload.transaction.gas_limit),
        maxFeePerGas: BigInt(payload.transaction.max_fee_per_gas),
        maxPriorityFeePerGas: BigInt(
          payload.transaction.max_priority_fee_per_gas,
        ),
      });
    },
    broadcastTransaction: (signed) =>
      rpc.sendRawTransaction({ serializedTransaction: signed as Hex }),
  },
};
const aomi = new Aomi({ baseUrl, signer: wallet });

// 1. Intent: name the contract, function, and arguments exactly.
const result = await aomi.agent.run(
  `On Base Sepolia call registerRoot(bytes32) on ${registry} with root ${root}.`,
);

// 2. Aomi built and simulated it; prepared work is a durable Commit whose
//    review is the execute_evm request with its simulation.
const session = await aomi.agent.openSession(result.sessionId);
try {
  for (const commit of session.commits.all()) {
    if (!commit.action || !session.commits.canExecute(commit)) continue;
    try {
      // 3. Verify: throws CallVerificationError listing every mismatch.
      expected.assert(session.commits.review(commit.commit_id));
    } catch (error) {
      if (!(error instanceof CallVerificationError)) throw error;
      await session.commits.reject(commit.commit_id);
      throw error;
    }
    // 4. Sign locally and submit; Commit Service records the outcome and the
    //    agent continues the thread with it.
    const done = await session.commits.execute(commit.commit_id, {
      expectedVersion: commit.version,
      expectedReviewDigest: commit.review?.digest,
    });
    console.log(done.state, done.transaction_url ?? done.transaction_id);
  }
} finally {
  session.close();
}
```

`verify(subject)` returns `{ ok, simulation, calls, mismatches }` instead of
throwing; each mismatch names its `call` index, `field` (`to`, `function`,
`args`, `value`, `chainId`, `simulation`, `count`, `data`, or `request`) and,
for arguments, the `argIndex`. Pass a list to `new ExpectedCalls([...])` for
multi-transaction requests; calls match in order. Omitted `args` and `value`
mean none and zero.

Accepted subjects are an `Action` or its `request` (from `run.on("action")`),
a Commit review (`session.commits.review(id)`), an EVM `sign` request with
declared `calls`, and the single-transaction `SignableCommit` passed to
`evm.signTransaction`. A `SignableCommit` carries no simulation, so check it
against an expectation for that one call after verifying the review. A
simulation of `"unavailable"` is rejected unless you pass
`new ExpectedCalls(calls, { allowUnavailableSimulation: true })`; `"failed"`
is always rejected. The runnable
[`custom-contract/anchor-root`](../../examples/headless/src/custom-contract/anchor-root.ts)
example shows this loop end to end.

### Session (high-level)

Owns authenticated streaming, ordered Event reduction, durable Commit execution,
and legacy Action execution.

```ts
import { Session, commitCapabilities } from "@aomi-labs/client";

const session = new Session(
  { baseUrl: "https://aomi.chat" },
  {
    actions: walletCapabilities,
    commits: commitCapabilities(wallets),
  },
);

// Blocking send — receives streamed updates until the agent finishes responding
const result = await session.send("Swap 1 ETH for USDC on Uniswap");
console.log(result.messages);

const unsubscribe = session.subscribe(() => {
  const { actions, commits, turnState } = session.getSnapshot();
  console.log(turnState, actions, commits);
});

await session.commits.execute(commitId);
await session.actions.execute(actionId);
unsubscribe();
session.close();
```

To run a session as one agent, name it in `target`:

```ts
const uniswapSession = new Session(client, {
  target: { agent: "aomi/uniswap" },
});
```

### Session API

#### Constructor

```ts
new Session(clientOptions: AomiClientOptions, sessionOptions?: SessionOptions)
// or pass an existing AomiClient instance:
new Session(client: AomiClient, sessionOptions?: SessionOptions)
```

| Option         | Default               | Description                                           |
| -------------- | --------------------- | ----------------------------------------------------- |
| `sessionId`    | `crypto.randomUUID()` | Agent session ID                                      |
| `target`       | `{}` (`aomi/main`)    | `{ agent: "publisher/name" }`: the agent it runs as   |
| `model`        | —                     | Optional model preference                             |
| `getUserState` | —                     | Reads canonical UserState when a turn starts          |
| `actions`      | `{}`                  | Legacy wallet Action capabilities                     |
| `commits`      | `{}`                  | Durable signing, broadcast, and recovery capabilities |
| `logger`       | —                     | Pass `console` for debug output                       |

Thread sessions keep their bound agent; naming another is refused with `thread_agent_mismatch`.

#### Methods

| Method                | Description                                                       |
| --------------------- | ----------------------------------------------------------------- |
| `send(message)`       | Send a message, wait for completion, return `{ messages, title }` |
| `sendAsync(message)`  | Send without waiting — stream in background, listen via events    |
| `interrupt()`         | Cancel current processing                                         |
| `sync()`              | Fetch the next ordered EventPage                                  |
| `fetchCurrentState()` | Hydrate from the session Event ledger                             |
| `getSnapshot()`       | Immutable SessionSnapshot                                         |
| `subscribe(listener)` | Subscribe for `useSyncExternalStore`                              |
| `startStreaming()`    | Start or resume live delivery                                     |
| `stopStreaming()`     | Stop the current stream and scheduled reconnect                   |
| `close()`             | Stop streaming and release listeners                              |

To edit a request, send the revised text with `{ edit: userMessageKey }`. To rerun an answer, send the original request text with `{ regenerate: assistantMessageKey }`. These options are mutually exclusive. Both replace the conversation from that user message onward and continue it as a normal turn, as in a linear chat. The snapshot echoes the new request immediately and sets `pendingReplacesMessageKey` to the replaced user message until the server's own events arrive. `SessionSnapshot.messages` contains the active conversation; `SessionSnapshot.events` retains the durable ledger. `projectConversationEvents(events)` derives active turns and traces from that ledger.

`interrupt()` immediately publishes `isStopping`, deduplicates pending requests, and keeps receiving partial text until the server acknowledges the actual terminal outcome. Only an interrupted outcome freezes partial text and sets `stoppedTurnId`. If completion or failure wins the race, its answer and status are preserved while final result pages drain. Optional `terminalTurns` retain scoped outcomes across bounded history without changing the audit ledger or cursor. A failed cancellation leaves streaming active and allows retry; a late response for an older turn cannot stop a newer active turn.

#### Snapshot

```ts
const unsubscribe = session.subscribe(() => {
  const snapshot = session.getSnapshot();
  console.log(snapshot.cursor, snapshot.turnState, snapshot.commits);
});

await session.commits.execute(commitId);
await session.actions.execute(actionId);
unsubscribe();
```

A start transport failure may occur after admission. `isStartUncertain` remains
true while active work may need reconciliation; Stop recovers its original intent
and idempotency key and never substitutes an unrelated active turn. A different
message is blocked during this uncertainty. Retrying the same message retains
the original operation; failed Stop remains retryable without losing its scope.

When fully drained history has no active work (or the session does not exist),
Stop releases the optimistic running state and restores Send. The original
intent/key remains available for a deliberate same-message retry. Canonical
terminal answers are preserved; matching text does not prove ownership or cause
a new start. Failed or stalled history reads remain retryable.

## CLI

The `aomi` command is its own package, `@aomi-labs/cli`; see its
[README](../cli/README.md). It signs in like the SDK: `aomi login` with a
device code, or headlessly with a key:

```bash
aomi whoami --private-key "$PRIVATE_KEY"                         # EVM, SIWE
aomi whoami --solana-private-key "$SOLANA_KEY" --cluster devnet  # Solana, SIWS
aomi pipeline stage supply --agent aave '{"asset":"USDC","amount":"100"}' --commit
```
