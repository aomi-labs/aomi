/**
 * Aomi TypeScript client walkthrough
 *
 * This is intentionally one linear script: no framework, no TUI, no wallet,
 * and no hidden helpers. Run it, then read it from top to bottom.
 */

import { Aomi, PipelineApiError, type MessageEvent } from "@aomi-labs/client";

const baseUrl = process.env.AOMI_BASE_URL?.trim() || "https://aomi.chat";

// 1. Create one SDK facade.
//
// With only `baseUrl`, guest mode is on by default. The client creates one
// Better Auth anonymous session on the first request, keeps its opaque session
// bearer in memory in Node, and reuses it. There is no API key setup step.
// Public `/v1` account login is a separate OAuth or first-party session
// concern; this walkthrough intentionally demonstrates the working guest path.
const aomi = new Aomi({ baseUrl });

console.log("1. Client created");
console.log(`   API: ${baseUrl}`);
console.log("   Auth: automatic guest");

// 2. Pick a session ID in your agent and persist it with the chat.
// Passing the same ID to later runs gives the Agent the same conversation.
const sessionId = crypto.randomUUID();

console.log("\n2. First Agent turn");
const first = await aomi.agent.run(
  "Remember that the demo word is cobalt. Reply with only: remembered.",
  { sessionId },
);
console.log(`   aomi> ${lastAgentText(first.messages)}`);

console.log("\n3. Second Agent turn, same session ID");
const second = await aomi.agent.run("What is the demo word?", {
  sessionId,
});
console.log(`   aomi> ${lastAgentText(second.messages)}`);
console.log(`   sessionId: ${second.sessionId}`);

// 3. Session management lives on the wire-close `raw` client. The friendly
// facade and raw transport share the same auth and underlying client instance.
const sessions = aomi.raw.agent.sessions;
const stored = await sessions.get(sessionId);
console.log("\n4. Stored session");
console.log(`   title: ${stored.title ?? "(untitled)"}`);

const renamed = await sessions.update(sessionId, {
  title: "TypeScript client walkthrough",
});
console.log(`   renamed: ${renamed.title}`);

const page = await sessions.list({ limit: 10 });
console.log(`   visible sessions: ${page.sessions.length}`);

// These are the remaining lifecycle calls; leave them commented so the new
// session remains available for inspection after the walkthrough finishes.
// await sessions.update(sessionId, { archived: true });
// await sessions.delete(sessionId);

// 4. Account identity is separate from the Agent session and from a wallet.
// A guest normally returns `null`. Connecting an onchain wallet does not
// silently create an account.
const account = await aomi.raw.fetchAccountProfile(sessionId);
console.log("\n5. Account");
console.log(
  account
    ? `   signed in as ${account.user.username ?? account.user.user_id}`
    : "   guest (no full account profile)",
);

// 5. Pipeline is a catalog + deterministic Build lifecycle on the same facade.
// Listing the main agent's operations and packages is read-only and lets an
// integrator discover the live catalog instead of hard-coding a second registry.
console.log("\n6. Pipeline catalog");
let pipelineAvailable = true;
try {
  const [operations, packages] = await Promise.all([
    aomi.raw.pipeline.agent().operations(),
    aomi.raw.pipeline.agent().packages(),
  ]);
  for (const entry of operations.entries.slice(0, 4)) {
    console.log(`   operation ${entry.name}`);
  }
  for (const entry of packages.entries.slice(0, 4)) {
    console.log(`   package   ${entry.name}`);
  }
} catch (error) {
  if (
    !(error instanceof PipelineApiError) ||
    error.status !== 403 ||
    error.code !== "insufficient_scope"
  ) {
    throw error;
  }
  pipelineAvailable = false;
  console.log(
    "   This deployment requires an authorized account for Pipeline.",
  );
  console.log("   Use the OAuth example to inspect the catalog here.");
}

// Optionally demonstrate a real catalog operation. The high-level build call:
//   - loads the operation's live JSON Schema,
//   - validates these arguments,
//   - builds the chain action,
//   - simulates it,
//   - returns a reviewable object.
//
// Stop at review. To proceed, call the matching raw chain transport's
// commit(build), then open the batch with aomi.commits.fromPipeline(build, result).
const pipelinePackage = process.env.AOMI_PIPELINE_PACKAGE?.trim();
const pipelineOperation = process.env.AOMI_PIPELINE_OPERATION?.trim();
const pipelineArgs = process.env.AOMI_PIPELINE_ARGS?.trim();

if (pipelineAvailable && pipelinePackage && pipelineOperation && pipelineArgs) {
  const args = parseArguments(pipelineArgs);
  const directory = aomi.raw.pipeline.agent().package(pipelinePackage);
  const operation = await directory.operation(pipelineOperation);
  console.log(`\n7. Pipeline operation: ${operation.name}`);
  console.log(`   ${operation.description}`);

  const family =
    operation.chainFamily ??
    (pipelineOperation.startsWith("svm_") ||
    "cluster" in args ||
    "instructions" in args ||
    "transaction" in args
      ? "svm"
      : "evm");
  const build = await aomi.raw.pipeline[family].build(
    directory.buildInput(operation, args),
  );
  console.log(`   chain: ${build.family}`);
  console.log(`   simulation: ${build.simulation.status}`);
  console.log(`   actions: ${build.actions.length}`);
  console.log("   commit: skipped (review boundary stays explicit)");
} else {
  console.log("\n7. Pipeline build skipped");
  console.log(
    pipelineAvailable
      ? "   Set AOMI_PIPELINE_PACKAGE, AOMI_PIPELINE_OPERATION, and AOMI_PIPELINE_ARGS to run it."
      : "   Guest Pipeline access is disabled on this deployment.",
  );
}

console.log("\nDone.");

function lastAgentText(messages: readonly MessageEvent[]): string {
  return (
    [...messages]
      .reverse()
      .find((message) => message.sender === "agent")
      ?.content?.trim() || "(no agent message)"
  );
}

function parseArguments(value: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new TypeError("AOMI_PIPELINE_ARGS must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}
