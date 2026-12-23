import {
  AomiApiError,
  RULE_ERROR_CODES,
  tokenChainLabel,
  type Aomi,
  type AomiRule,
  type AomiRuleAdmin,
  type AomiRuleChange,
  type AomiRulesChangeResult,
  type AomiRulesProposal,
  type AomiWalletRules,
} from "@aomi-labs/client";
import {
  CliError,
  baseUrlOf,
  connect,
  json,
  out,
  table,
  usage,
  type ConnectFlags,
} from "../context";
import { readArgs } from "./pipeline";

export type Flags = ConnectFlags & { json?: boolean; wallet?: string };
type WriteFlags = Flags & { yes?: boolean };

function timeLeft(expiresAt: number): string {
  const seconds = expiresAt - Math.floor(Date.now() / 1000);
  if (seconds <= 0) return "expired";
  return seconds >= 3600
    ? `${Math.floor(seconds / 3600)} h left`
    : `${Math.max(1, Math.floor(seconds / 60))} min left`;
}

const changeLines = (change: AomiRuleChange) =>
  change.lines.map((line) => `${line.loosens ? "↑" : "-"} ${line.text}`);

const day = (seconds: number) =>
  `${new Date(seconds * 1000).toISOString().slice(0, 10)} UTC`;

const adminOf = (admin: AomiRuleAdmin) =>
  admin.kind === "wallet"
    ? `${admin.address} (${admin.family}) approves by signing`
    : "you approve on Aomi";

/** One wallet: who approves, its rules with what they used, any waiting change. */
export function rulesLines(rules: AomiWalletRules): string[] {
  const lines = [
    `${rules.wallet_name}  ${rules.agent_wallet_id}`,
    `  Changes that give the agent more: ${adminOf(rules.admin)}`,
  ];
  if (!rules.rules.length) lines.push("  No rules: every request asks you");
  else
    lines.push(
      ...table([
        ["ID", "RULE", "USED", "UNTIL"],
        ...rules.rules.map(({ rule, sentence, used, held }) => [
          rule.id ?? "-",
          sentence,
          rule.limit
            ? `${used} / ${rule.limit.amount}${Number(held) ? ` (+${held} held)` : ""}`
            : "-",
          rule.until ? day(rule.until) : "always",
        ]),
      ]).map((row) => `  ${row}`),
    );
  if (rules.stopped_until)
    lines.push(`  Stopped by the agent until ${day(rules.stopped_until)}`);
  const pending = rules.pending;
  if (pending) {
    lines.push(`  Pending ${pending.id} · ${timeLeft(pending.expires_at)}`);
    for (const line of changeLines(pending)) lines.push(`    ${line}`);
  }
  return lines;
}

const changeUrl = (flags: ConnectFlags, id: string) =>
  `${baseUrlOf(flags)}/rules/${encodeURIComponent(id)}`;

const active = async (aomi: Aomi) =>
  (await aomi.account.wallets.agentWallets()).wallets.filter(
    (wallet) => wallet.archived_at === null,
  );

/** `--wallet`, else the account's one agent wallet. */
export async function walletOf(aomi: Aomi, flags: Flags): Promise<string> {
  if (flags.wallet) return flags.wallet;
  const wallets = await active(aomi);
  if (wallets.length === 1) return wallets[0]!.id;
  throw usage(
    wallets.length
      ? `Pass --wallet <id>: ${wallets.map((wallet) => `${wallet.id} (${wallet.name})`).join(", ")}`
      : "No agent wallets yet",
  );
}

/** `aomi rules`: each agent wallet with its rules. */
export async function list(flags: Flags): Promise<void> {
  const aomi = await connect(flags);
  const ids = flags.wallet
    ? [flags.wallet]
    : (await active(aomi)).map((wallet) => wallet.id);
  if (!ids.length) return out(flags.json ? "" : "No agent wallets yet");
  for (const [index, id] of ids.entries()) {
    const rules = await aomi.account.rules.get(id);
    if (flags.json) {
      json(rules);
      continue;
    }
    if (index) out();
    rulesLines(rules).forEach((line) => out(line));
  }
}

/** `aomi rules history`: what the wallet did lately that its rules counted. */
export async function history(flags: Flags): Promise<void> {
  const aomi = await connect(flags);
  const lines = await aomi.account.rules.history(await walletOf(aomi, flags));
  if (flags.json) return json(lines);
  if (!lines.length) return out("Nothing counted yet");
  table([
    ["WHEN", "WHAT", "WHERE"],
    ...lines.map((line) => [
      new Date(line.at * 1000).toISOString().slice(0, 16).replace("T", " "),
      `${line.action} ${line.amount} ${line.symbol}${line.held ? " (held)" : ""}`,
      `${line.place} · ${tokenChainLabel(line.chain)}`,
    ]),
  ]).forEach((row) => out(row));
}

/** The change, when it still waits for the admin and is `--wallet`'s. */
async function open(
  aomi: Aomi,
  id: string,
  { wallet }: Flags,
): Promise<AomiRuleChange> {
  let change: AomiRuleChange;
  try {
    change = await aomi.account.rules.getChange(id);
  } catch (error) {
    if (
      error instanceof AomiApiError &&
      error.code === RULE_ERROR_CODES.changeNotFound
    )
      throw new CliError(`No rule change ${id} on this account`);
    throw error;
  }
  if (change.state !== "awaiting_admin")
    throw new CliError(
      `This change isn't waiting for approval (${change.state})`,
    );
  if (wallet && wallet !== change.agent_wallet_id)
    throw new CliError(
      `Change ${id} is for wallet ${change.agent_wallet_id}, not ${wallet}. Nothing was decided`,
    );
  return change;
}

/** Only the owner's own session decides; `aomi login` is an app of theirs. */
const notOwner = (error: unknown) =>
  error instanceof AomiApiError &&
  (error.status === 401 || error.status === 403);

/** What a refused write or decision means here; anything else is rethrown. */
function refusal(error: unknown, url: string): never {
  if (error instanceof AomiApiError) {
    if (
      error.code === RULE_ERROR_CODES.changeNotOpen ||
      error.code === RULE_ERROR_CODES.changed
    )
      throw new CliError(
        "It was already decided, or the rules changed: aomi rules",
      );
    if (notOwner(error))
      throw new CliError(`This sign-in can't approve; open ${url}`, 3);
  }
  throw error;
}

/** The page where an admin wallet signs; exit 3, nothing was approved. */
function needsSignature(flags: Flags, change: AomiRuleChange): void {
  const url = changeUrl(flags, change.id);
  if (flags.json) json({ ...change, url });
  else {
    changeLines(change).forEach((line) => out(line));
    out(`Needs the signature of ${change.signer!.address}. Sign at ${url}`);
  }
  process.exitCode = 3;
}

const decide =
  (verb: "approve" | "decline", done: string) =>
  async (flags: Flags, id: string): Promise<void> => {
    const aomi = await connect(flags);
    const change = await open(aomi, id, flags);
    if (verb === "approve" && change.signer)
      return needsSignature(flags, change);
    try {
      const rules = await aomi.account.rules[`${verb}Change`](id);
      if (flags.json) return json(rules);
      out(done);
      rulesLines(rules).forEach((line) => out(line));
    } catch (error) {
      refusal(error, changeUrl(flags, id));
    }
  };

/** `aomi rules approve <id>`: a change that needs a wallet's signature prints its page. */
export const approve = decide("approve", "Approved");

/** `aomi rules decline <id>`: the rules stay as they are. */
export const decline = decide("decline", "Declined");

/**
 * Writes, or asks for `proposal` where this sign-in may not write, and says
 * how it landed: applied, unchanged, or waiting for approval. With `--yes` a
 * change you approve on Aomi is approved here too; one an admin wallet must
 * sign prints its page. Waiting exits 3.
 */
async function report(
  flags: WriteFlags,
  aomi: Aomi,
  walletId: string,
  write: () => Promise<AomiRulesChangeResult>,
  proposal: AomiRulesProposal,
): Promise<void> {
  let asked = false;
  const result = await write()
    .catch((error: unknown) => {
      if (!notOwner(error)) throw error;
      asked = true;
      return aomi.account.rules.propose(walletId, proposal);
    })
    .catch((error: unknown) => refusal(error, baseUrlOf(flags)));
  let { status, rules } = result;
  const filed = status === "waiting" ? rules.pending : null;
  if (filed && !filed.signer && flags.yes)
    try {
      rules = await aomi.account.rules.approveChange(filed.id);
      status = "applied";
    } catch (error) {
      refusal(error, changeUrl(flags, filed.id));
    }
  if (flags.json)
    json({ status, ...(filed ? { change_id: filed.id } : {}), rules });
  else {
    out(
      status === "unchanged"
        ? "No change"
        : status === "applied"
          ? "Applied"
          : `Filed as ${filed!.id} · waiting for approval`,
    );
    if (status === "waiting" && filed) {
      changeLines(filed).forEach((line) => out(`  ${line}`));
      out(
        filed.signer
          ? `Sign at ${changeUrl(flags, filed.id)}   ${filed.signer.address} must sign`
          : asked
            ? `Approve at ${changeUrl(flags, filed.id)}`
            : `aomi rules approve ${filed.id}`,
      );
    }
  }
  if (status === "waiting") process.exitCode = 3;
}

/**
 * `aomi rules add <json | path>`: add one rule, or put it in place of the one
 * with its id. The server checks it and says what it means.
 */
export async function add(flags: WriteFlags, input?: string): Promise<void> {
  if (!input) throw usage("aomi rules add <json | path>");
  let rule: AomiRule;
  try {
    rule = (await readArgs(input)) as AomiRule;
  } catch (error) {
    if (error instanceof SyntaxError)
      throw usage(`rule: not JSON (${error.message})`);
    throw error;
  }
  if (!rule || typeof rule.place !== "object" || !rule.place)
    throw usage(
      'rule: needs a place, e.g. {"action":"spend","token":"usdc","limit":{"amount":"200","per":"day"},"place":{"kind":"app","id":"uniswap"}}',
    );
  const aomi = await connect(flags);
  const walletId = await walletOf(aomi, flags);
  await report(
    flags,
    aomi,
    walletId,
    () => aomi.account.rules.save(walletId, rule),
    { set: [rule] },
  );
}

/** `aomi rules remove <rule-id>`. */
export async function remove(flags: WriteFlags, id: string) {
  const aomi = await connect(flags);
  const walletId = await walletOf(aomi, flags);
  const held = await aomi.account.rules.get(walletId);
  if (!held.rules.some((view) => view.rule.id === id))
    throw new CliError(`No rule ${id} on this wallet: aomi rules`);
  await report(
    flags,
    aomi,
    walletId,
    () => aomi.account.rules.remove(walletId, id),
    { remove: [id] },
  );
}
