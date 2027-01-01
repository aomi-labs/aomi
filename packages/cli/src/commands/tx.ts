import {
  CHAINS_BY_ID,
  CommitApprovalForbiddenError,
  CommitExpiredError,
  CommitNotFoundError,
  CommitStaleError,
  commitReason,
  isAomiSigning,
  isTerminalCommit,
  signingTrouble,
  type Aomi,
  type CommitHandle,
  type CommitRefView,
} from "@aomi-labs/client";
import {
  CliError,
  confirm,
  connect,
  err,
  json,
  out,
  rpcReady,
  usage,
  type ConnectFlags,
} from "../context";
import { answered, Card } from "../review";
import { loadState } from "../state";

type Flags = ConnectFlags & { json?: boolean };
const TIMEOUT_MS = 120_000;

async function open(aomi: Aomi, ref: string): Promise<CommitHandle> {
  try {
    return await aomi.commits.get(ref);
  } catch (error) {
    if (error instanceof CommitNotFoundError)
      throw new CliError(`No commit ${ref} on this account`);
    throw error;
  }
}

/** What the wallet paid the network, for a landed or reverted transaction. */
function fee(view: CommitRefView): string {
  if (view.network_fee?.payer !== "wallet") return "";
  const symbol =
    view.chain_family === "svm"
      ? "SOL"
      : CHAINS_BY_ID[Number(view.chain_ref)]?.nativeCurrency.symbol;
  return symbol ? ` · network fee ${view.network_fee.amount} ${symbol}` : "";
}

/** Where the commit ended up. */
export function outcome(view: CommitRefView): string {
  const answer = answered(view);
  if (answer) return answer.text;
  if (view.state === "confirmed")
    return view.signature
      ? `Signed · ${view.signature}`
      : `Confirmed · ${view.transaction_url ?? view.transaction_id ?? ""}${fee(view)}`;
  if (isTerminalCommit(view)) {
    const code = view.failure_code ?? "no failure code";
    const why =
      (!view.transaction_id || signingTrouble(view)) &&
      commitReason(view.failure_code);
    return `${view.state} · ${why ? `${why} (${code})` : code}${fee(view)}`;
  }
  if (isAomiSigning(view))
    return `${view.failure_code ? "Trying again" : "Aomi is signing"}; aomi tx review ${view.commit_id}`;
  return `Still ${view.state}; aomi tx review ${view.commit_id}`;
}

/** Follow the whole batch until it is over, or the timeout. A signed service
 * action is over once the service answers. */
export async function follow(
  handle: CommitHandle,
  signal?: AbortSignal,
): Promise<CommitRefView> {
  const deadline = Date.now() + TIMEOUT_MS;
  const over = () => {
    const answer = answered(handle.settlement.last)?.state;
    return (
      handle.settlement.done && answer !== "pending" && answer !== "unknown"
    );
  };
  while (!over() && Date.now() < deadline && !signal?.aborted) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await handle.refresh();
  }
  const { done, failed, last } = handle.settlement;
  return done ? (failed ?? last) : handle.next.view;
}

function finish(flags: Flags, view: CommitRefView) {
  if (flags.json) json(view);
  else out(outcome(view));
  const answer = answered(view)?.state;
  if (view.state !== "confirmed")
    process.exitCode = isTerminalCommit(view) ? 1 : 4;
  else if (answer && answer !== "applied")
    process.exitCode = answer === "rejected" || answer === "not_sent" ? 1 : 4;
}

/** `aomi tx`: what the current thread left to sign. */
export async function list(flags: Flags & { thread?: string }): Promise<void> {
  const thread = flags.thread ?? loadState().thread;
  if (!thread) return out("No thread yet");
  const aomi = await connect(flags);
  const session = await aomi.agent.openSession(thread);
  try {
    const commits = session.commits
      .all()
      .filter((view) => !isTerminalCommit(view));
    if (flags.json) return commits.forEach((item) => json(item));
    if (!commits.length) return out("Nothing to sign");
    for (const view of commits)
      out(
        `${view.commit_id}  ${view.chain_family} · ${view.state} · ${view.signer}`,
      );
  } finally {
    session.close();
  }
}

export async function review(flags: Flags, ref: string): Promise<void> {
  const handle = await open(await connect(flags), ref);
  try {
    const card = new Card(handle.view, handle.review);
    if (flags.json)
      json({ ...handle.view, whole: card.whole, guard: card.guard });
    else [...card.lines, card.guard].forEach((line) => out(line));
  } finally {
    handle.close();
  }
}

type Decide = Flags & { yes?: boolean; version?: number };

/** Show the commit; one this card can't show whole is decided on its page. */
function shown(handle: CommitHandle): Card {
  const card = new Card(handle.view, handle.review);
  [...card.lines, card.guard].forEach((line) => err(line));
  if (!card.whole)
    throw new CliError(
      `Review this on the sign page: ${card.view.sign_url}`,
      3,
    );
  return card;
}

/**
 * A yes to the version drawn: a person's, or --yes for the one it names. A
 * commit over the rules is signed once, by a person only: outside a
 * terminal it exits as needing them, its reasons printed.
 */
async function agreed(flags: Decide, verb: string, card: Card): Promise<void> {
  const { version } = card.view;
  if (card.asks.length && verb === "Sign") {
    if (!process.stdin.isTTY)
      throw new CliError(
        `It asks you: sign it in a terminal or at ${card.view.sign_url}`,
        3,
      );
    verb = "Sign once";
    flags = { ...flags, yes: false };
  }
  if (flags.yes && flags.version === undefined)
    throw usage("--yes needs --version <n>, as aomi tx review --json shows it");
  if (flags.version !== undefined && flags.version !== version)
    throw new CliError(`It is at version ${version} now; review it again`);
  if (!flags.yes && !(await confirm(`${verb}${card.scope}?`)))
    throw new CliError(`Did not ${verb.toLowerCase()}`);
}

/** Decide exactly what was shown: by its ref, every write names its version. */
export async function act(
  aomi: Aomi,
  view: CommitRefView,
  how: "approve" | "sign" | "reject",
): Promise<CommitRefView> {
  const handle = await open(aomi, view.commit_id);
  try {
    if (handle.view.version !== view.version)
      throw new CommitStaleError(
        "commit_version_conflict",
        "It changed; review it again",
      );
    if (how === "reject") return await handle.reject();
    if (how === "approve") return await handle.approve(view);
    return await handle.sign(undefined, {
      expectedVersion: view.version,
      expectedReviewDigest: view.review?.digest,
    });
  } catch (error) {
    if (error instanceof CommitApprovalForbiddenError)
      throw new CliError(
        `This sign-in can't sign it; sign at ${view.sign_url}`,
        3,
      );
    if (error instanceof CommitExpiredError)
      throw new CliError(expired(how, handle.view));
    throw error;
  } finally {
    handle.close();
  }
}

/**
 * A 410. Approving or rejecting signs nothing here. Signing can expire at the
 * callback after the broadcast, so it names the transaction it may have sent.
 */
function expired(how: Parameters<typeof act>[2], view: CommitRefView): string {
  if (how !== "sign") return "Expired · nothing was signed";
  const sent =
    (view.action?.kind === "broadcast"
      ? view.action.transaction_id
      : undefined) ?? view.transaction_id;
  return sent
    ? `Expired · ${sent} may have been sent: look it up before signing again`
    : "Expired";
}

/** The owner's yes to a parked commit: Aomi signs it with the agent wallet. */
export async function approve(
  flags: Decide & { wait?: boolean },
  ref: string,
): Promise<void> {
  const aomi = await connect(flags);
  const handle = await open(aomi, ref);
  try {
    const { view } = handle;
    if (view.state !== "awaiting_approval")
      throw new CliError(`This commit isn't waiting for you (${view.state})`);
    // What only the owner's wallet can sign, no sign-in approves: that is said
    // under its card.
    if (view.can_approve === false && view.rules?.verdict !== "owner")
      throw new CliError(
        `This sign-in can't sign for this wallet; sign at ${view.sign_url}`,
        3,
      );
    const card = shown(handle);
    if (card.owner)
      throw new CliError(`Your own wallet signs it: ${view.sign_url}`, 3);
    await agreed(flags, "Sign", card);
    await act(aomi, card.view, "approve");
    if (flags.wait === false) return out("Aomi is signing");
    err("Signing…");
    finish(flags, await follow(handle));
  } finally {
    handle.close();
  }
}

export async function reject(flags: Decide, ref: string): Promise<void> {
  const aomi = await connect(flags);
  const handle = await open(aomi, ref);
  try {
    const card = shown(handle);
    await agreed(flags, "Reject", card);
    const view = await act(aomi, card.view, "reject");
    if (flags.json) json(view);
    else out(outcome(view));
  } finally {
    handle.close();
  }
}

/** The commit `ref` with the local signer, its EVM key on the commit's chain
 * rather than the saved default. */
export async function signable(
  flags: ConnectFlags,
  ref: string,
): Promise<{ aomi: Aomi; handle: CommitHandle }> {
  const aomi = await connect(flags);
  const handle = await open(aomi, ref);
  if (flags.chain === "solana" && handle.view.chain_family !== "svm") {
    handle.close();
    throw usage("--chain solana requires a Solana commit");
  }
  const chain = Number(handle.view.chain_ref);
  if (
    handle.view.chain_family !== "evm" ||
    flags.chain !== undefined ||
    chain === (loadState().chain ?? 1)
  )
    return { aomi, handle };
  handle.close();
  const onChain = await connect({ ...flags, chain });
  return { aomi: onChain, handle: await open(onChain, ref) };
}

/** Sign with the local signer what was shown. */
export async function sign(flags: Decide, ref: string): Promise<void> {
  const { aomi, handle } = await signable(flags, ref);
  try {
    if (handle.state === "awaiting_approval")
      throw new CliError(
        `Its agent wallet signs it: aomi tx approve ${ref}`,
        3,
      );
    const card = shown(handle);
    if (!handle.canSign())
      throw new CliError(
        `No local signer for it: pass --private-key or --solana-private-key, aomi wallets signer set, or sign at ${handle.signUrl}`,
        3,
      );
    await agreed(flags, "Sign", card);
    await rpcReady(aomi, flags, card.view);
    await act(aomi, card.view, "sign");
    finish(flags, await follow(handle));
  } finally {
    handle.close();
  }
}

/** The exact reviewed commit, for an external signer. */
export async function exportCommit(flags: Flags, ref: string): Promise<void> {
  const handle = await open(await connect(flags), ref);
  try {
    json({ format: "aomi.commit.v1", commit: handle.view }, 2);
  } finally {
    handle.close();
  }
}
