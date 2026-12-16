/**
 * Solana from sign-in to a signed Commit, with one local key: SIWS sign-in,
 * one chat turn, a Pipeline Build, and its Commit signed by `solanaSigner`.
 */
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";

import { Aomi, normalizeSolanaCluster, wallet } from "@aomi-labs/client";
import { solanaSigner } from "@aomi-labs/client/solana";

const baseUrl = process.env.AOMI_BASE_URL?.trim() || "http://localhost:3000";
const secret = process.env.AOMI_SOLANA_PRIVATE_KEY?.trim();
if (!secret)
  throw new Error(
    "Set AOMI_SOLANA_PRIVATE_KEY (base58 or a solana-keygen JSON byte array)",
  );
const cluster = normalizeSolanaCluster(
  process.env.AOMI_SOLANA_CLUSTER || "solana:devnet",
);
if (!cluster)
  throw new Error("AOMI_SOLANA_CLUSTER must be mainnet, devnet or testnet");
const [pkg, operation, args] = [
  process.env.AOMI_PIPELINE_PACKAGE?.trim(),
  process.env.AOMI_PIPELINE_OPERATION?.trim(),
  process.env.AOMI_PIPELINE_ARGS?.trim(),
];
if (!pkg || !operation || !args)
  throw new Error(
    "Set AOMI_PIPELINE_PACKAGE, AOMI_PIPELINE_OPERATION and AOMI_PIPELINE_ARGS (JSON) for the Build",
  );

// The same key signs in (SIWS) and signs the Commit. `cluster` tells the
// agent which cluster the wallet is on; a custom RPC serves that cluster.
const rpcUrl = process.env.SOLANA_RPC_URL?.trim();
const svm = solanaSigner(secret, {
  cluster,
  rpcUrls: rpcUrl ? { [cluster]: rpcUrl } : undefined,
});
const aomi = new Aomi({
  baseUrl,
  auth: wallet(svm),
  signer: { svm },
});

// 1. Sign in: the first account call runs the SIWS challenge.
const me = await aomi.account.me();
console.log(`1. Signed in as ${me.user?.id} with ${svm.address} (${cluster})`);

// 2. One chat turn. The agent sees the wallet and its cluster.
const turn = await aomi.agent.thread().send("What is my SOL balance?");
console.log(`2. aomi> ${turn.reply}`);

// 3. Build: stage and simulate one operation. Nothing is signed yet.
const pipeline = aomi.raw.pipeline;
const directory = pipeline.agent().package(pkg);
const descriptor = await directory.operation(operation);
const build = await pipeline.svm.build(
  directory.buildInput(descriptor, JSON.parse(args)),
);
if (build.family !== "svm" || build.status !== "simulated" || !build.digest)
  throw new Error("Expected a simulated Solana Build");
console.log(`3. Built ${build.family} ${operation}`);
console.log(`   simulation: ${build.simulation.status}`);
for (const change of build.simulation.balanceChanges)
  console.log(`   ${change.asset} ${change.amount}`);

// 4. Commit, review, sign. Commit Service renews the blockhash right before
// the key signs, then sends and confirms it.
const commit = aomi.commits.fromPipeline(
  build,
  await pipeline.svm.commit(build),
);
try {
  console.log(`4. Commit ${commit.view.commit_id} · ${commit.kind}`);
  const terminal = createInterface({ input: stdin, output: stdout });
  const answer = await terminal.question("   Sign and send it? [y/N] ");
  terminal.close();
  if (answer.trim().toLowerCase() !== "y") {
    await commit.reject();
    console.log("   Rejected; nothing was signed.");
  } else {
    await commit.sign();
    const settled = await commit.settled();
    console.log(`   ${settled.state} ${settled.transaction_id ?? ""}`);
  }
} finally {
  commit.close();
}
