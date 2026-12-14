# @aomi-labs/client

TypeScript client for the Aomi on-chain agent backend. Works in Node.js and browsers.

## Anonymous execution preview

Use the separate `@aomi-labs/client/v2` entry for the public catalog and
Build API. The example runs against staging. Supply an external sender
you control. It simulates without paying, signing or broadcasting.

```ts
import { Aomi } from "@aomi-labs/client/v2";

const client = new Aomi({ environment: "staging" });
const result = await client.tx(
  { chain: 8453, to: "0x000000000000000000000000000000000000dEaD", value: "0" },
  { sender: process.env.SENDER! },
);
const build = result.singleBuild();
console.log(build.effects, build.price, build.can);
```

Search with `client.tools.search("swap")`, inspect a tool with
`client.tools.get(name)`, or read `client.tools.dsl()`. Pass a DSL
`program` or JSON `plan` to `client.run`. Simulate explicitly in a program.
`client.call(name, args, { sender, simulate: "evm" })` appends simulation
for a package tool that returns staged steps. Use `"svm"` for Solana.
Core evm_stage_* and svm_stage_* calls select their own family. Read-only
calls return `result.value`. Check `result.builds` for zero or many Builds.

Use `client.program()` to construct a plan without interpolating DSL text.
Each call returns a reference. Use `field(name)` and `at(index)` to pass
one result into another tool. The example below simulates once.

```ts
const plan = client.program();
const staged = plan.call("evm_stage_tx", {
  chain_id: 8453, to, data: "0x", value: "0", description: "Test transfer",
});
plan.simulate("evm", staged.field("steps"));
const result = await client.run({ plan, sender });
```

A review URL contains a private credential. Share it only with the intended
reviewer. To resume, store `build.exportHandle()` in secret storage and
use `client.builds.restore(handle)`. The handle grants access to the
entire run. Default Build JSON omits both credentials. For a replay, pass
the original explicit `idempotencyKey` and `replay: build.exportHandle()`
with the same inputs. If the first response was lost, the key alone cannot
recover the run. A replay restores Builds and sets `result.replayed`.
The original program value is unavailable on replay.

`build.retrieve()` returns unsigned transactions and a receipt. Without
a payer it throws `PaymentRequired` on a priced, unpaid Build. Its
`x402` getter exposes the challenge header. For automatic checkout pass
`{ payment: { method: x402(wallets, { network, asset, payTo }), maxPrice: "0.05" } }`
to retrieve. Import `x402` from the same entry. Pin the expected CAIP-2
network, USDC contract or mint, and recipient independently. Prices are
decimal USDC strings. A staging server can also offer mainnet payments.
Refresh after a lost response before attempting another payment.

### Account preview

Requires the matching Edge and API server rollout. Pass an existing
REST grant from the same environment or use `oauth(manager)` for refresh.
An MCP grant and a legacy agent key cannot authorize this API.

```ts
import { Aomi, oauth } from "@aomi-labs/client/v2";

const client = new Aomi({ environment: "staging", auth: oauth({ grant }) });
const build = await client.builds.get(buildId);
const payment = { method: "credits", maxPrice: "0.05" } as const;
if (build.can.retrieve) {
  const bundle = await build.retrieve({ payment });
  // Hand the unsigned transactions to the customer wallet.
}
```

Discovery is public. Read, retrieve and commit require `aomi:read`,
`aomi:act` and `aomi:execute` respectively. A paid checkout needs a
budgeted grant and an explicit price limit. A signed-in run can supply
a customer sender for simulation. Omit it to use the account wallet.
Only call `await build.commit({ payment })` after approval to sign and
broadcast from a managed wallet owned by the account. Action flags reflect
the preview. The server verifies grants, funds and wallet policy again.

### Pay for customer Builds from your backend

After the server and Portal rollout, open **Project keys** at
`/settings/projects` on the Portal for your environment. Choose a daily
USDC limit, save the one-time secret in your server's secret store and
keep it out of browser bundles. Rotation preserves the project, purchases
and daily usage. Revocation disables the key. A project can retrieve its
own unsigned transactions. It cannot chat, access account data or sign.

```ts
import { Aomi } from "@aomi-labs/client/v2";

const apiKey = process.env.AOMI_PROJECT_KEY;
if (!apiKey || !/^aomi_pk_[a-f0-9]{64}$/.test(apiKey)) {
  throw new Error("Missing or invalid project key");
}
const client = new Aomi({
  environment: "staging",
  apiKey: apiKey as `aomi_pk_${string}`,
});
const result = await client.tx(
  { chain: 8453, to: recipient, value: "0" },
  { sender: customerAddress, idempotencyKey: orderId },
);
const build = result.singleBuild();
if (!build.can.retrieve) throw new Error(build.actions.retrieve.reason);
// Check the effects against the customer's approved order before checkout.
const bundle = await build.retrieve({
  payment: { method: "project", maxPrice: "0.05" },
});
```

Authenticate your customer and bind the Build ID to their order on your
server. A project key covers every customer of that project. Return the
unsigned bundle only to the customer who approved that order. Their
wallet signs and broadcasts. For raw HTTP, use the same project bearer
on run, read and retrieve. Send a stable `Idempotency-Key` on run and
`{ "digest": "...", "max_price_atomic": "50000" }` on retrieve for a
0.05 USDC ceiling.

### Choose the entry point

| Goal | Start here |
| --- | --- |
| Run the equivalent of MCP `aomi_run` | `client.run({ program, sender })` or `client.run({ plan, sender })` |
| Let Aomi choose the steps | `await client.chat(message)`, then `await result.session.chat(followUp)` |
| Keep a conversation open | Use `client.session(id)` for chat and run. Save the latest `onCheckpoint` value and call `client.resume(checkpoint)` after a disconnect. |
| Process events | Use `onEvent` with chat for events and a final result, or iterate `client.stream(message)` for events only. |
| Pin a tool's input types | Run `node examples/pin-tool.mjs evm_stage_tx > evm-stage-tx.ts` from the package. Review and commit the schema. Call `await bindTool(client, tool)` to check for drift before use. |
| Retrieve several Builds | Use `result.retrieveAll({ payment, maxTotal: "0.10" })`. Inspect each retrieved, failed or skipped item. Purchases already completed stand if a later checkout fails. |
| Recover managed execution | Read `(await client.builds.get(id)).execution` and call `refresh()` or `wait()` on that execution. |
| Track your own wallet | Call `build.track(hashes, { source, delivery })` after retrieval. Supply a receipt lookup for each source hash and optionally a destination lookup for the batch. Source confirmation alone cannot verify bridge delivery. |

The root import remains available for existing Agent, Pipeline and account
code. Migrate one flow at a time. A legacy private Agent key belongs to
the root client. For V2, choose anonymous access, a REST OAuth grant, or
a server project key. Keep your MCP session in the MCP client.

## Existing root import

The production API is `https://aomi.chat`; pass it as `baseUrl` (the CLI
uses it by default).

## Which credential do I need?

Most integrations need nothing: start as a guest and add a credential only when
a call asks for one.

| Credential      | When you need it                                                  | How to get it                                                                                                                          | How to pass it                                                |
| --------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| None (guest)    | Default. Guest-safe Agent and Pipeline calls.                     | Nothing to do — the SDK creates an anonymous session on the first request.                                                             | Omit `auth`.                                                  |
| OAuth client ID | A user signs in your CLI, agent, or server process (device flow). | Register a public device client once — see [Register an OAuth client](#register-an-oauth-client). No secret.                           | `auth: oauth({ clientId: process.env.AOMI_OAUTH_CLIENT_ID })` |
| Agent key       | Only for **private** Agents. Public Agents never need one.        | Get it from the Agent's owner. The Aomi team issues the first key to the owner, who can rotate it with `POST /api/account/agent-keys`. | `apiKey` option, CLI `--api-key`, or `AOMI_API_KEY`.          |
| Account bearer  | Account-scoped calls (credits, Agent keys, linked identities).    | `aomi login`, or your own signed-in session.                                                                                           | `getAccountBearer`, CLI `--account-bearer`.                   |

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

// This client registration is bound to the Agent REST resource.
// Agent calls can also acquire its grant lazily.
await aomi.auth.login({ for: "agent" });
console.log(await aomi.auth.status());
await aomi.auth.logout();
```

### Register an OAuth client

`oauth()` needs a public client ID. The `aomi` CLI registers one for itself;
for your own integration, register a device client once and keep its
`client_id` (it is not a secret, and there is no client secret):

```bash
curl -sX POST https://aomi.chat/api/auth/oauth2/register \
  -H 'content-type: application/json' \
  -d '{
    "client_name": "My Aomi agent",
    "token_endpoint_auth_method": "none",
    "grant_types": ["urn:ietf:params:oauth:grant-type:device_code", "refresh_token"],
    "resources": ["https://aomi.chat/v1/agent"],
    "scope": "aomi:read aomi:act aomi:execute offline_access"
  }'
# => { "client_id": "...", ... }  → export AOMI_OAUTH_CLIENT_ID=<client_id>
```

Registration only accepts public clients (`token_endpoint_auth_method: "none"`)
with exactly the device-code and refresh-token grants, and exactly one REST
resource. For Pipeline, register a second client with resource
`https://aomi.chat/v1/pipeline` and the same scopes.

Agent REST uses the exact OAuth resource `https://<portal>/v1/agent`; Pipeline
REST uses `https://<portal>/v1/pipeline`. Use a separately registered client
for each resource; one device client cannot request both audiences. A host that already owns token
acquisition can still supply a low-level `oauth` token provider to
`AomiClient`. Headless grant stores contain rotating refresh tokens and must
be treated as secrets.

The public MCP resource is `https://mcp.aomi.dev/` (scopes `mcp`,
`aomi:read`, `aomi:act`, `aomi:execute`, where a higher rung holds the lower
ones); an agent-locked MCP is
`https://mcp.aomi.dev/<publisher>/<name>` with the same scopes. A deployment
without an MCP host serves them at `https://<portal>/v1/mcp` and
`https://<portal>/v1/mcp/<publisher>/<name>`.
The retired `/v1/agents/<agent>/mcp`, `/api/mcp` and `/api/mcp/direct` paths are not aliases. On the public MCP, discovery (`initialize`, `tools/list`), the public
tools (`aomi_search`, `aomi_run`) and the cap tools (`aomi_read`,
`aomi_retrieve` with a Build `cap` argument) need no token; an agent-locked MCP needs a
token for every call, including discovery. Other tools use Better Auth OAuth with
PKCE and an exact resource audience, and a token without the tool's scope gets
an `insufficient_scope` challenge naming it.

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

### High-level SDK

`Aomi` is the product-oriented facade. Pipeline carries a portable Build
without a conversation; Agent owns its session and turn lifecycle. Supplying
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

const build = await aomi.pipeline.build(
  "supply",
  { asset: "USDC", amount: "100" },
  { package: "aomi/aave" },
);

renderPreview(build.summary, build.actions, build.simulation);
// Commit is always explicit. On EVM it prepares a durable execution group
// (status "committed", provider_invoked: false); nothing is sent yet.
const preparation = await build.commit();
if ("commits" in preparation) {
  const commits = aomi.pipeline.evm.commits(preparation);
  for (const view of commits.all()) {
    if (commits.canExecute(view)) await commits.execute(view.commit_id);
  }
  commits.close();
}

const agentResult = await aomi.agent.run("Supply 100 USDC to Aave");
console.log(agentResult.messages);
console.log(agentResult.commits); // durable CommitView snapshots

// The wire-close client is always available without a second instance.
await aomi.raw.pipeline.root();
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
connection Instant in Settings › Connections. Pause, resume, restore and
withdraw stay with the owner's portal session.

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

### Low-level Pipeline API

`AomiClient` stays close to the stateless public protocol. Stable EVM and SVM
primitives have distinct DTOs and lifecycle transitions; TypeScript rejects a
commit of a merely staged Build.

Build V2 values retain the server's native action records, `origin`, `expiresAt`,
`digest`, and `attestation`. Pass the complete value through simulate/commit;
do not reconstruct it from displayed calls. Commit never executes a wallet
request itself, and an expired Build requires fresh preparation.

Commit prepares or recovers a durable execution group on both families. It
returns the owned `thread_id` and the Commit Service `commits`; nothing is
signed or sent yet.

- **EVM** returns `status: "committed"` with `provider_invoked: false` and the
  original `actions`. Pass the result to `aomi.pipeline.evm.commits(preparation)`
  to get a `CommitController`, then `execute`, `reject` or `refresh` each
  returned `commit_id` through `/v1/pipeline/evm/commits/{id}`. Do not send the
  returned `requests` to a wallet directly.
- **SVM** works the same way through `aomi.pipeline.svm.commits(preparation)`.
  A Solana transaction is renewed on a fresh blockhash right before it is
  signed.

`aomi.pipeline.build(name, args)` hides the family: its `commit()` returns a
`CommitHandle` for the first Commit to sign.

The direct staging helpers translate calls into Catalog staging parameters.
Pipeline chooses the authorizing account from account policy: a caller `from`
override is rejected. SVM cluster/payer overrides and non-base64 instruction
data are currently unsupported and rejected rather than ignored.

```ts
import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";

// Any contract you own; here an anchor registry storing Merkle roots.
const anchorAbi = parseAbi(["function registerRoot(bytes32 root)"]);
const registry: Address = "0xYourAnchorRegistry";
const root: Hex = "0xYour32ByteMerkleRoot";

const staged = await client.pipeline.evm.stage({
  actions: [
    {
      to: registry,
      chain_id: 84532,
      description: "Register Merkle root",
      data: {
        signature: "registerRoot(bytes32)",
        args: [root],
        raw: encodeFunctionData({
          abi: anchorAbi,
          functionName: "registerRoot",
          args: [root],
        }),
      },
      value: 0n,
    },
  ],
});
const simulated = await client.pipeline.evm.simulate(staged);
const committed = await client.pipeline.evm.commit(simulated);

const svmStaged = await client.pipeline.svm.stage({
  kind: "instructions",
  instructions: [
    {
      description: "Transfer",
      instructions: [{ program_id: "...", accounts: [], data_base64: "..." }],
    },
  ],
});
```

Portable builds preserve backend transaction records and operation provenance.
Commit returns Commit Service `commits` and their `thread_id`, plus operation
output in `result`; EVM also returns its `requests` (`ActionRequest[]`). The
SDK never signs them automatically. Continue either family through
`aomi.pipeline.evm.commits()` or `aomi.pipeline.svm.commits()`, as above.

The Catalog is filesystem-like and arbitrary live operations deliberately stay
runtime-schema-driven:

```ts
const root = await client.pipeline.root();
// An agent by slug; none is aomi/main.
const lender = client.pipeline.agent("acme/lender");
const operation = await lender.operation("supply");

const result = await lender.invoke("supply", {
  asset: "USDC",
  amount: "100",
}); // arguments are checked against operation.inputSchema before POST

const skillMarkdown = await lender.package("acme/aave").skill("lending.md");
```

Integrations use filesystem discovery, scoped operations, and chain-specific Builds.
The base package does not claim compile-time knowledge of live package
operations; Catalog-specific generation remains a separate later capability.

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

// `registry` and `root` as in the Pipeline example above.
const baseUrl = process.env.AOMI_BASE_URL ?? "https://api.aomi.dev";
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
