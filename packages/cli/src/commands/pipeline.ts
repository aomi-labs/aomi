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
  return aomi.pipeline.scope({ agent: flags.agent, package: flags.package });
}

/** A JSON object, a file, @file, or - for stdin. */
export async function readArgs(
  input?: string,
): Promise<Record<string, unknown>> {
  if (!input) return {};
  const text =
    input === "-"
      ? await new Response(process.stdin as unknown as ReadableStream).text()
      : input.trim().startsWith("{")
        ? input
        : await readFile(input.replace(/^@/, ""), "utf8");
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

/** Stage and simulate; with --commit, also make the commit to sign. */
export async function stage(
  flags: Flags & { commit?: boolean; chainFamily?: "evm" | "svm" },
  name: string,
  args?: string,
): Promise<void> {
  if (flags.chain === "solana" && flags.chainFamily === "evm")
    throw usage("--chain solana conflicts with --chain-family evm");
  const aomi = await connect(flags);
  const built = await aomi.pipeline.build(name, await readArgs(args), {
    agent: flags.agent,
    package: flags.package,
    chainFamily: flags.chain === "solana" ? "svm" : flags.chainFamily,
  });
  if (flags.json) json({ type: "build", ...built.raw.toJSON() });
  else {
    out(
      `Build ${built.digest}  ${built.chainFamily}  expires ${new Date(built.expiresAt).toISOString()}`,
    );
    for (const change of built.balanceChanges)
      out(`Balance   ${JSON.stringify(change)}`);
    for (const approval of built.approvals)
      out(`Approval  ${JSON.stringify(approval)}`);
  }
  if (!flags.commit) return;
  const commit = await built.commit();
  try {
    if (flags.json) json({ type: "commit", ...commitEvent(commit) });
    else err(commitHint(commit, Boolean(process.stderr.isTTY)));
    process.exitCode = 3;
  } finally {
    commit.close();
  }
}
