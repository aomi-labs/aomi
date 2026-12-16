import { readFile } from "node:fs/promises";
import type { PipelineDirectory } from "@aomi-labs/client";
import { connect, err, json, out, usage, type ConnectFlags } from "../context";
import { commitEvent, commitHint } from "./chat";

type Flags = ConnectFlags & {
  json?: boolean;
  agent?: string;
  package?: string;
  filter?: string;
};

export function printDirectory(
  flags: { json?: boolean; filter?: string },
  directory: PipelineDirectory,
) {
  const entries = directory.entries.filter(
    (entry) => !flags.filter || entry.name.includes(flags.filter),
  );
  if (flags.json) return entries.forEach((entry) => json(entry));
  for (const entry of entries)
    out(`${entry.name}${entry.description ? `  ${entry.description}` : ""}`);
}

/** The agent's operations (none is the main agent), or one package's of them. */
function scope(aomi: Awaited<ReturnType<typeof connect>>, flags: Flags) {
  const agent = aomi.raw.pipeline.agent(flags.agent);
  return flags.package ? agent.package(flags.package) : agent;
}

async function readInput(input: string, inline: boolean): Promise<string> {
  if (input === "-")
    return new Response(process.stdin as unknown as ReadableStream).text();
  return inline ? input : readFile(input.replace(/^@/, ""), "utf8");
}

/** A JSON object, a file, @file, or - for stdin. */
export async function readArgs(
  input?: string,
): Promise<Record<string, unknown>> {
  if (!input) return {};
  const text = await readInput(input, input.trim().startsWith("{"));
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw usage("Arguments must be a JSON object");
  return value as Record<string, unknown>;
}

export async function operations(flags: Flags): Promise<void> {
  const aomi = await connect(flags);
  printDirectory(flags, await scope(aomi, flags).operations());
}

export async function operation(flags: Flags, name: string): Promise<void> {
  const aomi = await connect(flags);
  json(await scope(aomi, flags).operation(name));
}

export async function invoke(
  flags: Flags & { idempotencyKey?: string },
  name: string,
  args?: string,
): Promise<void> {
  const aomi = await connect(flags);
  json(
    await scope(aomi, flags).invoke(name, await readArgs(args), {
      idempotencyKey: flags.idempotencyKey,
    }),
  );
}

/** Run code without retrieving, approving or signing any resulting Build. */
export async function run(
  flags: Flags & { sender?: string; idempotencyKey?: string },
  input: string,
): Promise<void> {
  const program = await readInput(input, !input.startsWith("@"));
  if (!program.trim()) throw usage("A program is required");
  const aomi = await connect({ ...flags, codeMode: true });
  const { value, builds, warnings } = await aomi.run({
    program,
    sender: flags.sender,
    idempotencyKey: flags.idempotencyKey,
    agent: flags.agent,
    packages: flags.package ? [flags.package] : undefined,
  });
  json({
    value,
    builds: builds.map((build) => ({
      ...build.toJSON(),
      effects: build.effects,
      fees: build.fees,
      policy: build.policy,
    })),
    warnings,
  });
}

/** Preserve the portable Build and local-signing contract of pipeline stage. */
export async function stage(
  flags: Flags & { commit?: boolean; chainFamily?: "evm" | "svm" },
  name: string,
  args?: string,
): Promise<void> {
  if (flags.chain === "solana" && flags.chainFamily === "evm")
    throw usage("--chain solana conflicts with --chain-family evm");
  const aomi = await connect(flags);
  const directory = scope(aomi, flags);
  const operation = await directory.operation(name);
  const input = await readArgs(args);
  const family =
    flags.chain === "solana"
      ? "svm"
      : (flags.chainFamily ??
        operation.chainFamily ??
        (name.startsWith("svm_") ||
        "cluster" in input ||
        "instructions" in input ||
        "transaction" in input
          ? "svm"
          : "evm"));
  const pipeline = aomi.raw.pipeline;
  const built = await pipeline[family].build(
    directory.buildInput(operation, input),
  );
  if (built.family !== family || built.status !== "simulated" || !built.digest)
    throw new Error("Expected a simulated Build for the requested family");
  if (flags.json) json({ type: "build", ...built });
  else {
    out(
      `Build ${built.digest}  ${built.family}  expires ${new Date(built.expiresAt).toISOString()}`,
    );
    for (const change of built.simulation.balanceChanges)
      out(`Balance   ${JSON.stringify(change)}`);
    for (const approval of built.simulation.approvals)
      out(`Approval  ${JSON.stringify(approval)}`);
  }
  if (!flags.commit) return;
  const result =
    built.family === "evm"
      ? await pipeline.evm.commit(built)
      : await pipeline.svm.commit(built);
  const commit = aomi.commits.fromPipeline(built, result);
  try {
    if (flags.json) json({ type: "commit", ...commitEvent(commit) });
    else err(commitHint(commit, Boolean(process.stderr.isTTY)));
    process.exitCode = 3;
  } finally {
    commit.close();
  }
}
