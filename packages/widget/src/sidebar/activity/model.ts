import type {
  ActionRequest,
  AomiServiceLocation,
  MessageCommitReview,
  SessionAction as Action,
  CommitController,
  CommitView,
  Display,
  DisplayChip,
  Event,
} from "@aomi-labs/client";
import {
  isAomiSigning,
  isMessageReview,
  parseChainId,
  serviceAnswer,
  verifiedMessageAction,
  normalizeSolanaCluster,
  signingTrouble,
  summarizeSimulation,
} from "@aomi-labs/client";
import { STATES, type StateLabel } from "@/ui/aomi/states";
import { bridgeStatus } from "./bridge";
import { selectTaskRuns } from "@aomi-labs/react";
import { svmTransactionLabel } from "./transaction-label";

type BridgeStatus = NonNullable<ReturnType<typeof bridgeStatus>>;
type RecordValue = Record<string, unknown>;
export type ActivityTransaction = {
  id: string;
  sequence?: number;
  turnId: string | null;
  family: "evm" | "svm";
  label: string;
  kind: string;
  /** The heading and icon key of what this card stands for (`faceOf`). */
  face?: { title: string; icon?: string };
  /** The staging step's display, when that step staged only this card. */
  display?: Display;
  location?: AomiServiceLocation;
  chainId?: number;
  cluster?: string;
  raw: RecordValue;
  stage: "staged" | "simulated" | "simulation-failed" | "committed";
  action?: Action;
  actionIndex?: number;
  committedWire?: string;
  commit?: CommitView;
  bridge?: BridgeStatus | "unverified";
};

/** Where a commit Aomi signs and sends stands, in the word the chat and the
 * panel both use. Nothing for one that the person signs, or that is over in
 * a way its own record tells best. */
export function aomiSignedState(commit: CommitView): StateLabel | undefined {
  const trouble = signingTrouble(commit);
  if (trouble === "retrying") return STATES.retrying;
  // It ended, or never goes on, without having been sent.
  if (trouble && trouble !== "slow") return STATES.notSent;
  return isAomiSigning(commit) ? STATES.signing : undefined;
}

/** Commits awaiting the wallet or the user's approval, in signing order:
 * whole groups in the order they were committed, each by its own leg index.
 * A later group (another chain, say) never cuts in while an earlier one still
 * has legs to sign. An atomic group shows only its leader: the rest go with
 * it. An approved commit is Aomi's to sign. */
export function selectReviewQueue(
  commits: readonly CommitView[],
  controller: Pick<CommitController, "review" | "plan"> | undefined,
): CommitView[] {
  if (!controller) return [];
  // A group arrives with its first commit: a batch, or a lone commit.
  const group = (commit: CommitView) =>
    commit.batch?.batch_id ?? commit.commit_id;
  const arrival = new Map<string, number>();
  commits.forEach((commit, index) => {
    if (!arrival.has(group(commit))) arrival.set(group(commit), index);
  });
  const order = (commit: CommitView) => arrival.get(group(commit)) ?? 0;
  return commits
    .filter(
      (commit) =>
        !(commit.batch?.index && controller.plan?.(commit).atomic) &&
        (commit.state === "awaiting_approval" ||
          // What Aomi signs by itself waits for nobody.
          ((commit.state === "needs_signature" ||
            commit.state === "awaiting_broadcast") &&
            commit.signing_mode !== "auto" &&
            commit.approval?.state !== "approved")) &&
        controller.review(commit.commit_id) !== undefined,
    )
    .sort(
      (a, b) =>
        order(a) - order(b) || (a.batch?.index ?? 0) - (b.batch?.index ?? 0),
    );
}

/** The commit each group Aomi signs by itself is at: its first that has not
 * landed, with what stops it for good. `partly`: an earlier one did land. */
export function selectSigning(commits: readonly CommitView[]) {
  const groups = new Map<string, CommitView[]>();
  for (const commit of commits) {
    if (commit.signing_mode !== "auto" && commit.approval?.state !== "approved")
      continue;
    const id = commit.batch?.batch_id ?? commit.commit_id;
    groups.set(id, [...(groups.get(id) ?? []), commit]);
  }
  return [...groups.values()].flatMap((members) => {
    const ordered = members.sort(
      (a, b) => (a.batch?.index ?? 0) - (b.batch?.index ?? 0),
    );
    const at = ordered.findIndex(({ state }) => state !== "confirmed");
    if (at < 0) return [];
    const commit = ordered[at]!;
    const trouble = signingTrouble(commit);
    return [
      {
        commit,
        trouble:
          trouble === "slow" || trouble === "retrying" ? undefined : trouble,
        partly: at > 0,
      },
    ];
  });
}

function record(value: unknown): RecordValue | undefined {
  if (typeof value === "string") {
    try {
      return record(JSON.parse(value));
    } catch {
      return undefined;
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined;
}
const string = (value: unknown) =>
  typeof value === "string" ? value : undefined;
const number = (value: unknown) =>
  typeof value === "number" ? value : undefined;
const ids = (value: unknown): number[] =>
  Array.isArray(value)
    ? value.filter((id): id is number => typeof id === "number")
    : [];
/** Staged rows and commits may spell a cluster differently. */
const clusterRef = (value?: string) => normalizeSolanaCluster(value) ?? value;

/** The pending ids a staged record stands for: a Solana bundle lists its
 * instructions' ids, every other record names one. */
const stagedIds = (tx: RecordValue): number[] => {
  if (Array.isArray(tx.pending_ix_ids)) return ids(tx.pending_ix_ids);
  const id = number(tx.pending_tx_id) ?? number(tx.pending_ix_id);
  return id == null ? [] : [id];
};
/** The pending ids a staged wrap, such as a flash loan, holds now (`call:4`,
 * `ix:4`): they go out inside it, never by themselves. A stage tool names them
 * on its result, a prepare tool on the entry it staged. */
const consumedIds = (value: RecordValue): number[] =>
  Array.isArray(value.consumed)
    ? value.consumed.flatMap((step) => {
        const id = /^(?:call|ix|tx):(\d+)$/.exec(String(step))?.[1];
        return id ? [Number(id)] : [];
      })
    : [];
/** A direct svm_stage_ix call's instructions: one transaction to the user. */
function instructionBundle(items: unknown[]): RecordValue | undefined {
  const records = items
    .map(record)
    .filter((item): item is RecordValue => item != null);
  if (!records.length) return undefined;
  return {
    ...records[0],
    pending_ix_ids: records.flatMap(stagedIds),
  };
}

/** A tool result without the envelopes the host may wrap it in. */
function unwrapResult(value: unknown): RecordValue | undefined {
  const result = record(value);
  if (!result || result.is_error === true || "error" in result) return result;
  if ("__aomi_tool_value" in result)
    return unwrapResult(result.__aomi_tool_value);
  if ("__aomi_tool_return" in result)
    return unwrapResult(result.__aomi_tool_return);
  if (
    ("__aomi_tool_routes" in result || "RoutedToolReturn" in result) &&
    "value" in result
  )
    return unwrapResult(result.value);
  return result;
}

/** The package an activated id belongs to: a hosted package's skill
 * (`<publisher>/<package>/<skill>`) names its package, any other id is one. */
const packageOf = (id: string): string =>
  id.split("/").length === 3 ? id.slice(0, id.lastIndexOf("/")) : id;

/** Only the host's reviewed asset can supply a mark for this service. */
export function serviceAssetChip(
  chips: Display["chips"] | undefined,
  location: AomiServiceLocation,
  asset: unknown,
  symbol: unknown,
) {
  return chips?.find(
    (chip): chip is Extract<DisplayChip, { kind: "asset" }> =>
      chip.kind === "asset" &&
      chip.package === location.package &&
      chip.network === location.network &&
      chip.asset === asset &&
      chip.symbol === symbol,
  );
}

/** How a signed service action reads: by what the service acknowledged. */
export function receiptStatus(
  tx: ActivityTransaction,
): (StateLabel & { detail?: string }) | undefined {
  if (tx.commit?.state !== "confirmed" || !tx.location) return;
  const { state, label, detail } = serviceAnswer(tx.commit);
  switch (state) {
    case "pending":
      return STATES.confirming;
    case "not_sent":
      return STATES.notSent;
    case "rejected":
      return { ...STATES.rejected, tone: "danger" };
    case "unknown":
      return { label: "Unconfirmed" };
    case "applied":
      return { ...STATES.done, ...(label && { label }), detail };
  }
}

/** Shared by the chat sidebar and standalone sign page. */
export function messageCard(review: MessageCommitReview, view: CommitView) {
  const action = verifiedMessageAction(review);
  return {
    kind: "message",
    label: action?.title ?? (review.description || "Sign message"),
    ...(action
      ? { location: action.location }
      : view.chain_family === "svm"
        ? { cluster: view.chain_ref }
        : { chainId: messageChainId(review) }),
  };
}

/**
 * The network a message signature is for, only when the message itself names
 * it: an EIP-712 `domain.chainId`. A commit's own chain id is the wallet's
 * active chain for a plain-text message, so it never counts.
 */
function messageChainId({ payloads }: MessageCommitReview): number | undefined {
  for (const payload of Array.isArray(payloads) ? payloads : []) {
    const raw = record(record(record(payload)?.typed_data)?.domain)?.chainId;
    const chainId = parseChainId(raw);
    if (chainId) return chainId;
  }
  return undefined;
}

/** Only complete tool records are projected; streamed child previews are not authoritative. */
function toolRecord(
  event: Event,
): { name: string; result: RecordValue; display?: Display } | undefined {
  let name: string, result: unknown;
  if (event.type === "message" && event.tool_result) {
    name = event.tool_name ?? event.tool_result[0];
    result = record(event.tool_result[1]);
  } else if (event.type === "tool_complete" || event.type === "tool_update") {
    name = event.tool_name;
    result = record(event.result);
  } else return;
  const unwrapped = unwrapResult(result);
  return unwrapped
    ? { name, result: unwrapped, display: event.display }
    : undefined;
}

/** A card's fields for transaction `index` of a wallet request. */
function requestCard(
  request: Exclude<Action["request"], { type: "user_input" }>,
  index: number,
) {
  const raw = (request.type === "sign"
    ? request
    : request.transactions[index]) as unknown as RecordValue;
  return {
    family:
      request.type === "execute_svm" ||
      (request.type === "sign" && request.chainFamily === "svm")
        ? ("svm" as const)
        : ("evm" as const),
    label:
      request.type === "execute_svm"
        ? svmTransactionLabel(request.transactions[index])
        : (string(raw.label) ??
          string(raw.description) ??
          (request.type === "sign"
            ? "Sign wallet request"
            : `Transaction ${index + 1}`)),
    kind:
      request.type === "sign"
        ? "signature"
        : (string(raw.kind) ?? "transaction"),
    chainId: number(raw.chain_id) ?? number(raw.chainId),
    cluster: string(raw.cluster),
    raw,
  };
}

/** A rule change that is over, for History. */
export type SettledRules = {
  key: string;
  sequence: number;
  wallet: { id: string; name: string };
  state: "applied" | "declined" | "expired";
};

/**
 * The rule changes this chat's agent made: `asked` for with `rules_propose`,
 * oldest first (the server says which still wait), and `applied` at once.
 */
export function selectRuleChanges(events: readonly Event[]) {
  const asked = new Map<string, number>();
  const applied: SettledRules[] = [];
  for (const event of events) {
    const tool = toolRecord(event);
    if (tool?.name !== "rules_propose" && tool?.name !== "rules_tighten")
      continue;
    const rules = record(tool.result.rules);
    if (tool.result.status === "waiting") {
      const id = string(record(rules?.waiting)?.id);
      if (id && !asked.has(id)) asked.set(id, event.sequence);
    } else if (tool.result.status === "applied") {
      const wallet = record(rules?.wallet);
      const [id, name] = [string(wallet?.id), string(wallet?.name)];
      const key = `${id}:${rules?.revision}`;
      if (id && name && !applied.some((entry) => entry.key === key))
        applied.push({
          key,
          sequence: event.sequence,
          wallet: { id, name },
          state: "applied",
        });
    }
  }
  return {
    asked: [...asked].map(([id, sequence]) => ({ id, sequence })),
    applied,
  };
}

function sameInstruction(raw: RecordValue, ix: RecordValue): boolean {
  return (
    Boolean(raw.program_id) &&
    ix.program_id === raw.program_id &&
    ix.data_base64 === raw.data_base64 &&
    JSON.stringify(ix.accounts) === JSON.stringify(raw.accounts)
  );
}

/** Match immutable transaction content, never labels or the ordinal in a batch. */
function sameTransaction(
  staged: ActivityTransaction,
  action: Action,
  index: number,
): boolean {
  const request = action.request;
  if (request.type === "execute_evm" && staged.family === "evm") {
    const tx = request.transactions[index];
    const raw = staged.raw;
    return (
      tx.chain_id === raw.chain_id &&
      tx.from.toLowerCase() === string(raw.from)?.toLowerCase() &&
      tx.to.toLowerCase() === string(raw.to)?.toLowerCase() &&
      tx.data.toLowerCase() === string(raw.data)?.toLowerCase() &&
      (tx.value ?? "0") === (raw.value ?? "0")
    );
  }
  if (request.type === "execute_svm" && staged.family === "svm") {
    const tx = request.transactions[index];
    if (
      tx.unsigned_transaction_base64 &&
      tx.unsigned_transaction_base64 === staged.committedWire
    )
      return true;
    if (
      tx.unsigned_transaction_base64 &&
      tx.unsigned_transaction_base64 ===
        staged.raw.unsigned_transaction_base64 &&
      tx.cluster === staged.cluster &&
      tx.payer === staged.raw.payer
    )
      return true;
    // Lane 1 instructions become one transaction at commit. Compare instruction
    // content after the backend strips its internal pending/lifecycle fields.
    const raw = staged.raw;
    return (
      tx.cluster === staged.cluster &&
      tx.payer === raw.payer &&
      Boolean(raw.program_id) &&
      tx.instructions.some((value) =>
        sameInstruction(raw, value as RecordValue),
      )
    );
  }
  return false;
}

/** What a draft does, to tell whether it was prepared again. A name alone is
 * not enough: on EVM it is the same call to the same contract, on Solana the
 * same step of a package, whose record names the trade and its amount. */
const workOf = (tx: ActivityTransaction) => {
  const does =
    tx.family === "evm"
      ? [string(tx.raw.to)?.toLowerCase(), string(tx.raw.data)?.slice(0, 10)]
      : [tx.kind === "transaction" ? undefined : tx.kind];
  return tx.label && does.every(Boolean)
    ? [tx.turnId, tx.chainId, tx.cluster, tx.label, ...does].join("|")
    : undefined;
};

/** Without the drafts a later preparation replaced: the same work, prepared
 * again in the same turn, and that one went to be signed. A draft that goes to
 * be signed itself stays, so two equal trades are two. */
const withoutReplaced = (transactions: ActivityTransaction[]) => {
  const last = new Map<string, number>();
  for (const tx of transactions) {
    const work = tx.action || tx.commit ? workOf(tx) : undefined;
    if (work) last.set(work, Math.max(last.get(work) ?? 0, tx.sequence ?? 0));
  }
  return transactions.filter(
    (tx) =>
      tx.action ||
      tx.commit ||
      (tx.sequence ?? 0) >= (last.get(workOf(tx) ?? "") ?? 0),
  );
};

export function selectActivity(
  events: readonly Event[],
  pendingActions: readonly Action[] = [],
  commits: readonly CommitView[] = [],
) {
  const ordered = [...events].sort((a, b) => a.sequence - b.sequence);
  const turnId =
    [...ordered]
      .reverse()
      .find(
        (event) =>
          event.type === "message" && event.sender === "user" && event.turn_id,
      )?.turn_id ??
    [...ordered].reverse().find((event) => event.turn_id)?.turn_id ??
    null;
  const packages = new Set<string>();
  const addActivated = (result: RecordValue) => {
    if (
      result.error ||
      result.is_error === true ||
      !Array.isArray(result.activated)
    )
      return;
    for (const id of result.activated)
      if (typeof id === "string" && id) packages.add(packageOf(id));
  };
  const staged = new Map<string, ActivityTransaction>();
  /** Each pending id's card: a bundle's instruction ids share one. */
  const byId = new Map<string, ActivityTransaction>();
  /** The tool event that created each commit, for commits with no staged tx. */
  const commitOrigins = new Map<
    string,
    { sequence: number; turnId: string | null; display?: Display }
  >();
  const checks: BridgeStatus[] = [];
  const actions = new Map<string, Action>();
  const actionOrder = new Map<string, number>();
  // Pending ids are unique per family and thread across networks, not scoped
  // to the turn that staged them, so replay removes the same drafts. A Solana
  // bundle goes when any of its instructions does: what is left is not the
  // transaction that was staged.
  const discard = (family: "evm" | "svm", gone: readonly number[]) => {
    for (const [key, tx] of staged)
      if (
        tx.family === family &&
        stagedIds(tx.raw).some((id) => gone.includes(id))
      )
        staged.delete(key);
  };
  for (const event of ordered) {
    if (event.type === "action") {
      if (event.request.type === "user_input") continue;
      if (!actionOrder.has(event.id)) actionOrder.set(event.id, event.sequence);
      const prior = actions.get(event.id);
      if (!prior || prior.revision <= event.revision)
        actions.set(event.id, event);
      continue;
    }
    if (event.type === "task_activity") {
      // Only package attribution crosses this boundary. Child previews
      // must never supply drafts, commits or other wallet state.
      if (
        event.kind === "tool_call" &&
        event.tool_name === "activate_package"
      ) {
        const result = unwrapResult(event.result_preview);
        if (result) addActivated(result);
        else if (event.display && !event.display.quiet) {
          // A clipped preview still has the host's per-activation chips.
          for (const chip of event.display.chips)
            if (chip.kind === "text" && chip.icon?.startsWith("package:"))
              packages.add(packageOf(chip.icon.slice("package:".length)));
        }
      }
      continue;
    }
    const tool = toolRecord(event);
    if (!tool) continue;
    const { name, result, display } = tool;
    // The host discards a failed step's drafts and names them on the failed
    // call's result (`step_discarded`), error or not.
    if (Array.isArray(result.step_discarded))
      for (const entry of result.step_discarded) {
        const value = record(entry);
        if (value?.chain_kind === "evm" || value?.chain_kind === "svm")
          discard(value.chain_kind, ids(value.ids));
      }
    if (result.error || result.is_error === true) continue;
    if (name === "bridge_status") {
      if (
        event.type === "tool_update" ||
        (event.type === "message" &&
          (event.sender === "user" || event.is_streaming))
      )
        continue;
      const check = bridgeStatus(result);
      if (check) checks.push(check);
      continue;
    }
    if (Array.isArray(result.commits))
      for (const view of result.commits) {
        const id = string(record(view)?.commit_id);
        if (id && !commitOrigins.has(id))
          commitOrigins.set(id, {
            display,
            sequence: event.sequence,
            turnId: event.turn_id,
          });
      }
    if (name === "activate_package") addActivated(result);
    // The rules skill also comes on with the wallets package.
    if (name.startsWith("rules_")) packages.add("rules");
    // The family comes from the payload: prepared records name it, Solana
    // records carry a cluster, EVM ones a chain id. A tool's name says
    // nothing (a "jupiter" agent may stage on EVM).
    const familyOf = (
      value: Record<string, unknown>,
      fallback: "svm" | "evm",
    ) =>
      value.chain_kind === "svm" || value.chain_kind === "evm"
        ? value.chain_kind
        : typeof value.cluster === "string"
          ? "svm"
          : value.chain_id != null
            ? "evm"
            : fallback;
    const family = familyOf(result, name.startsWith("svm_") ? "svm" : "evm");
    if (name === "evm_discard_tx" || name === "svm_discard_tx") {
      discard(family, ids(result.discarded));
      continue;
    }
    discard(family, consumedIds(result));
    // Protocol staging tools list their pending txs under `staged`; the
    // chain stage tools return one record (SVM wraps it in `tx` or `ix`).
    const stagedRecords = Array.isArray(result.staged)
      ? result.staged
      : Array.isArray(result.instructions)
        ? [instructionBundle(result.instructions)]
        : [record(result.tx) ?? record(result.ix) ?? result];
    // A step's display speaks for its record only when it staged one.
    const own = stagedRecords.length === 1 ? display : undefined;
    for (const raw of stagedRecords) {
      const tx = record(raw);
      if (!tx) continue;
      const members = stagedIds(tx);
      const pendingId = members[0];
      const txFamily = familyOf(tx, family);
      discard(txFamily, consumedIds(tx));
      if (pendingId != null && tx.current_lifecycle === "queued") {
        const id = `${event.turn_id}:${txFamily}:${pendingId}`;
        const previous = staged.get(id);
        const item: ActivityTransaction = {
          id,
          sequence: previous?.sequence ?? event.sequence,
          turnId: event.turn_id,
          family: txFamily,
          label: string(tx.label) ?? string(tx.description) ?? "",
          kind: string(tx.kind) ?? "transaction",
          display: own,
          chainId: number(tx.chain_id),
          cluster: string(tx.cluster),
          raw: tx,
          bridge:
            (name === "bridge_prepare" || name === "stage_bridge") &&
            tx.kind === "bridge"
              ? "unverified"
              : undefined,
          stage: previous?.stage ?? "staged",
        };
        staged.set(id, item);
        for (const member of members)
          byId.set(`${event.turn_id}:${txFamily}:${member}`, item);
      }
    }
    const sim = record(result.simulation);
    if (sim) {
      const affected = ids(
        result.resolved_ids ??
          result.tx_ids ??
          result.ix_ids ??
          (typeof result.tx_id === "number" ? [result.tx_id] : []),
      );
      const success =
        summarizeSimulation(sim)?.passed ??
        (typeof sim.batch_success === "boolean"
          ? sim.batch_success
          : "err" in sim
            ? sim.err == null
            : undefined);
      if (success !== undefined)
        for (const id of affected) {
          const item = byId.get(`${event.turn_id}:${family}:${id}`);
          if (item && !item.action)
            item.stage = success ? "simulated" : "simulation-failed";
        }
    }
    if (
      ["pending_approval", "broadcast_inflight", "aa_sign_request"].includes(
        String(result.status),
      )
    ) {
      for (const id of ids(
        result.tx_ids ?? result.svm_ix_ids ?? result.ix_ids,
      )) {
        const item = byId.get(`${event.turn_id}:${family}:${id}`);
        if (item) {
          item.stage = "committed";
          item.committedWire = string(result.unsigned_tx);
        }
      }
    }
  }
  for (const action of pendingActions) {
    if (action.request.type === "user_input") continue;
    const previous = actions.get(action.id);
    if (!previous || previous.revision <= action.revision)
      actions.set(action.id, action);
  }
  const transactions = [...staged.values()];
  for (const action of actions.values()) {
    const request = action.request;
    if (request.type === "user_input") continue;
    const count = request.type === "sign" ? 1 : request.transactions.length;
    for (let index = 0; index < count; index++) {
      const linkedStage =
        request.type === "execute_evm" &&
        "commitStages" in request &&
        Array.isArray(request.commitStages)
          ? request.commitStages[index]
          : undefined;
      const linkedCommit =
        typeof linkedStage === "string"
          ? commits.find((commit) => commit.stage_id === linkedStage)
          : undefined;
      let matches = transactions.filter(
        (tx) =>
          !tx.action &&
          tx.turnId === action.turn_id &&
          (linkedStage
            ? tx.id === linkedStage || sameTransaction(tx, action, index)
            : sameTransaction(tx, action, index)),
      );
      if (
        request.type === "execute_svm" &&
        matches.length > 1 &&
        !matches[0].committedWire
      ) {
        // Preserve multiplicity: two identical staged instructions do not both
        // become signed when the assembled transaction contains only one.
        const candidates = [...matches];
        matches = [];
        for (const ix of request.transactions[index].instructions) {
          const found = candidates.findIndex((candidate) =>
            sameInstruction(candidate.raw, ix as RecordValue),
          );
          if (found >= 0) matches.push(...candidates.splice(found, 1));
        }
        if (!matches.length && candidates.length) matches = [candidates[0]];
      }
      const match = matches[0];
      if (match) {
        Object.assign(match, {
          stage: "committed",
          sequence:
            match.sequence ?? actionOrder.get(action.id) ?? action.sequence,
          turnId: action.turn_id,
          action,
          actionIndex: index,
          commit: linkedCommit ?? match.commit,
        });
        if (request.type === "execute_svm") {
          const assembled = request.transactions[index];
          match.label = svmTransactionLabel(assembled, match.label);
          // The surviving row stands for every staged id it absorbed, so its
          // commit's declared sources still find it (`owns`).
          if (matches.length > 1) {
            match.raw = {
              ...match.raw,
              pending_ix_ids: [
                ...new Set(matches.flatMap((tx) => stagedIds(tx.raw))),
              ],
            };
            match.display = undefined;
          }
          for (const duplicate of matches.slice(1))
            transactions.splice(transactions.indexOf(duplicate), 1);
        }
        continue;
      }
      transactions.push({
        id: `${action.id}:${index}`,
        sequence: actionOrder.get(action.id) ?? action.sequence,
        turnId: action.turn_id,
        ...requestCard(request, index),
        stage: "committed",
        action,
        actionIndex: index,
        commit: linkedCommit,
      });
    }
  }
  // The staged ids each commit declares, so a card knows whether it stands
  // for all of its commit even when the event page holds only some legs.
  const declared = new Map<string, number[]>();
  for (const commit of commits) {
    // The staged ids a commit carries: its batch's own sources, else its stage
    // id `<family>:<id>,<id>…` (a single commit, such as a Solana Ask).
    const sourceIds = commit.batch
      ? commit.batch.sources
          .filter(
            (source) =>
              source.thread_id === commit.thread_id &&
              source.chain_family === commit.chain_family &&
              source.chain_ref === commit.chain_ref &&
              source.stage_id === commit.stage_id,
          )
          .map((source) => source.source_id)
      : (commit.stage_id.split(":")[1] ?? "")
          .split(",")
          .filter((part) => part !== "")
          .map(Number)
          .filter(Number.isInteger);
    declared.set(commit.commit_id, sourceIds);
    for (const sourceId of sourceIds) {
      const match = transactions.find((tx) => {
        const sameChain =
          tx.family === "evm"
            ? tx.chainId != null && String(tx.chainId) === commit.chain_ref
            : clusterRef(tx.cluster) === clusterRef(commit.chain_ref);
        return (
          tx.family === commit.chain_family &&
          stagedIds(tx.raw).includes(sourceId) &&
          sameChain
        );
      });
      if (match) {
        match.stage = "committed";
        match.commit = commit;
        if (
          !match.bridge ||
          commit.state !== "confirmed" ||
          !commit.transaction_id
        )
          continue;
        const source =
          match.family === "svm" ? clusterRef(match.cluster) : match.chainId;
        for (const check of checks) {
          if (
            check.commitId !== commit.commit_id ||
            check.sourceId !== String(sourceId) ||
            check.source !== source ||
            check.sourceHash !== commit.transaction_id
          )
            continue;
          match.bridge = check;
          if (check.state !== "pending" && check.state !== "unknown") break;
        }
      }
    }
  }
  // A commit no row claims is its own row, from its review: a message
  // signature, which stages nothing, or work staged outside this chat's
  // tools (Pipeline).
  for (const commit of commits) {
    const claimed = transactions.some(
      (tx) => tx.commit?.commit_id === commit.commit_id,
    );
    if (!commit.review || claimed) continue;
    const origin = commitOrigins.get(commit.commit_id);
    const row = {
      id: `commit:${commit.commit_id}`,
      sequence: origin?.sequence,
      turnId: origin?.turnId ?? null,
      family: commit.chain_family,
      stage: "committed" as const,
      commit,
    };
    const review = commit.review.request;
    if (isMessageReview(review)) {
      transactions.push({
        ...row,
        ...messageCard(review, commit),
        display: origin?.display,
        raw: {},
      });
      continue;
    }
    // A batch member's own leg, else its place in the one request.
    const leg = commit.batch && commit.review.legs[commit.batch.index];
    const target = leg || review;
    if (target.type === "user_input") continue;
    transactions.push({
      ...row,
      ...requestCard(target, leg ? 0 : (commit.batch?.index ?? 0)),
    });
  }
  const claims = new Map<string, number>();
  for (const tx of transactions)
    if (tx.commit)
      claims.set(
        tx.commit.commit_id,
        (claims.get(tx.commit.commit_id) ?? 0) + 1,
      );
  // A card owns its commit when it is the commit's only card and stands for
  // every source the commit declares (a commit's own row always does).
  const owns = (tx: ActivityTransaction) => {
    const id = tx.commit?.commit_id ?? "";
    if (claims.get(id) !== 1) return false;
    const sources = declared.get(id) ?? [];
    if (sources.length <= 1 || tx.id.startsWith("commit:")) return true;
    const staged = stagedIds(tx.raw);
    return sources.every((source) => staged.includes(source));
  };
  for (const tx of transactions) tx.face = faceOf(tx, owns(tx));
  const shown = withoutReplaced(transactions);
  const runs = Object.values(selectTaskRuns(ordered));
  return {
    turnId,
    agents: runs.filter((run) => run.toolName !== "run_workflow"),
    workflows: runs.filter((run) => run.toolName === "run_workflow"),
    packages: [...packages],
    history: shown.filter((tx) =>
      tx.action ? tx.action.state !== "pending" : tx.turnId !== turnId,
    ),
    transactions: shown.filter(
      (tx) => tx.turnId === turnId || tx.action?.state === "pending",
    ),
  };
}

/**
 * A card's heading and icon, from one source: the commit's display when the
 * card is the commit's only row; else the card's own label (a leg of a shared
 * commit keeps its own); else the display of the step that staged just it.
 */
export function faceOf(
  tx: ActivityTransaction,
  ownsCommit: boolean,
): NonNullable<ActivityTransaction["face"]> {
  // The host's verified action has priority over the tool's chat topic.
  if (tx.location) return { title: tx.label };
  if (tx.kind === "message" && tx.display?.title.source === "model")
    return { title: tx.display.title.done, icon: tx.display.icon };
  const commit = ownsCommit ? tx.commit?.display : undefined;
  if (commit && (tx.kind !== "message" || commit.title.source === "model"))
    return { title: commit.title.done, icon: commit.icon };
  const label = tx.label.split("\n")[0]!.trim();
  return {
    title: label || tx.display?.title.done || "",
    icon: tx.display?.icon,
  };
}

/** Keep compatibility Actions only when no durable source owns that Action. */
export function selectLegacyReviewAction(
  events: readonly Event[],
  actions: readonly Action[],
  commits: readonly CommitView[],
): Action | undefined {
  const activity = selectActivity(events, actions, commits);
  const durableActionIds = new Set(
    [...activity.transactions, ...activity.history]
      .filter((transaction) => transaction.commit)
      .map((transaction) => transaction.action?.id)
      .filter((id): id is string => Boolean(id)),
  );
  return actions.find(
    (action) =>
      action.request.type !== "user_input" && !durableActionIds.has(action.id),
  );
}
