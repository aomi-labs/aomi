"use client";

import { useRef, useState } from "react";
import {
  AomiApiError,
  commitReason,
  tokenChainLabel,
  type AomiSignResult,
  type AomiToSignNow,
  type CommitView,
} from "@aomi-labs/client";
import {
  protectionCode,
  protectionFailure,
} from "@/account/protection/protection-model";
import { useOwnerWallet } from "@/account/protection/use-owner-wallet";
import { usePayloadSigner } from "@/account/protection/use-payload-signer";
import { useShellAomi } from "@/account/transport";
import {
  refusedSigned,
  reviewErrorTitle,
} from "@/sidebar/activity/presentation";
import { useAomiWalletKit } from "@/wallet/context";
import { walletKey } from "@/wallet/wallet-utils";

/** A signature takes a moment: one this close to its end is made again. */
const MARGIN = 10;
/** What to sign is no longer what the card shows. */
class Moved extends Error {}
/** Made for a card that says `seen`, at `version`. Making it moves the commit's
 * version on, and the server still takes the one the card had. */
type Asked = { commit: string; version: number; seen: string };
type Kept = Asked & { until: number; result: AomiSignResult };

const live = (until: number) => until > Date.now() / 1000;
/** What the owner says yes to, beside the trade itself, which never changes. */
const saidBy = ({ rules, owner_sign, max_network_fee }: CommitView) =>
  JSON.stringify([rules, owner_sign, max_network_fee]);

/** What the network fee did while the card was open, where that says more than
 * the card alone: one that went down stops nobody. */
function feeMoved(
  { max_network_fee: before }: CommitView,
  { max_network_fee: after }: CommitView,
) {
  if (!after) return undefined;
  if (!before) return "The network fee is known now";
  return Number(after.amount) > Number(before.amount)
    ? "The network fee went up"
    : undefined;
}

/**
 * The commit of a batch the owner signs now, and where it is among them. An EVM
 * batch is one operation, so one signature stands for all of it. On Solana
 * each has its own, and the next one waits until the one before landed.
 */
export function ownerLeg({ batch }: { batch: readonly CommitView[] }) {
  const at = batch.findIndex(
    ({ state, owner_sign }) => state === "awaiting_approval" && owner_sign,
  );
  const commit = batch[at];
  const alone = batch.length > 1 && commit && commit.chain_family !== "evm";
  return {
    commit,
    label: alone ? `Sign ${at + 1} of ${batch.length}` : undefined,
    waits: Boolean(
      alone && batch.slice(0, at).some(({ state }) => state !== "confirmed"),
    ),
  };
}

/** What moved while the card was open, in the words the card has for it. */
export function whatMoved(
  before: CommitView,
  after: CommitView | undefined,
): string | undefined {
  if (!after || after.state !== "awaiting_approval") return undefined;
  const what =
    after.rules?.revision !== before.rules?.revision
      ? "Your rules changed"
      : after.rules?.title !== before.rules?.title
        ? after.rules?.title
        : after.owner_sign?.text !== before.owner_sign?.text
          ? after.owner_sign?.text
          : feeMoved(before, after);
  return what && `${what}. Review it again.`;
}

/** The same, and something where the card itself is as it was. */
function moved(before: CommitView, after: CommitView | undefined) {
  if (!after || after.state !== "awaiting_approval") return undefined;
  return (
    whatMoved(before, after) ??
    (saidBy(before) === saidBy(after)
      ? "The wallet moved since. Sign it again."
      : "This request changed. Review it again.")
  );
}

/** Why the server did not take it, when that says something to the owner. */
function refusal(error: unknown, chain: string): string {
  switch (protectionCode(error)) {
    case "commit_chain_changing":
      return `${tokenChainLabel(chain)} is changing its rules. Try again in a minute.`;
    case "commit_owner_signature_invalid":
      return "That signature doesn’t fit. Check the account in your wallet.";
    case "commit_waits_for_the_one_before":
      return "The one before has to land first.";
  }
  const refused = refusedSigned(protectionCode(error));
  if (refused) return refused;
  const why = commitReason(protectionCode(error));
  return why ? `${why} Nothing was sent.` : protectionFailure(error);
}

/**
 * A trade the chain wants the owner's own signature for (`owner_sign`). Aomi
 * makes what is signed when the button is clicked, and one click asks for one
 * signature.
 */
export function useOwnerSign(
  commit: CommitView | undefined,
  /** Reads it again, and answers how it is now. */
  refresh: () => Promise<CommitView | undefined>,
) {
  const aomi = useShellAomi();
  const ask = usePayloadSigner();
  // The owner's wallet is the active one by the time it can be clicked.
  const { canSignV1Transaction } =
    useAomiWalletKit().identity.svmCapabilities ?? {};
  const owner =
    commit?.state === "awaiting_approval" ? commit.owner_sign : undefined;
  const wallet = useOwnerWallet(
    owner && { address: owner.signer, name: owner.name, chain: owner.chain },
  );
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string>();
  /** Its time was over. Nothing went wrong; it only has to be signed again. */
  const [late, setLate] = useState(false);
  const [second, setSecond] = useState<Asked & { ask: AomiToSignNow }>();
  const busy = useRef(false);
  // Signed, but Aomi never got it. The next click sends it, and asks nothing.
  const kept = useRef<Kept>(undefined);
  if (!commit || !owner) return undefined;

  const id = commit.commit_id;
  const seen = saidBy(commit);
  const same = (made: Asked | undefined) =>
    made?.commit === id && made.seen === seen;
  const next =
    same(second) && live(second!.ask.valid_until - MARGIN) ? second : undefined;

  const sign = async () => {
    if (busy.current) return;
    busy.current = true;
    setSigning(true);
    setError(undefined);
    setLate(false);
    let failed: string | undefined;
    const again = async () =>
      moved(commit, await refresh().catch(() => undefined));
    try {
      const held = kept.current;
      let signed: Kept;
      if (held && same(held) && live(held.until)) signed = held;
      else {
        kept.current = undefined;
        const { version } = next ?? commit;
        const now =
          next?.ask ??
          (await aomi.account.protection.prepareCommit(
            id,
            version,
            owner.chain.startsWith("solana:")
              ? { canSignV1Transaction }
              : undefined,
          ));
        const key = (address: string) =>
          walletKey(owner.chain.startsWith("eip155:") ? "evm" : "svm", address);
        if (now.chain !== owner.chain || key(now.signer) !== key(owner.signer))
          throw new Moved();
        const until = now.valid_until;
        try {
          signed = { commit: id, version, seen, until, result: await ask(now) };
        } catch (caught) {
          failed = reviewErrorTitle(caught);
          return;
        }
        if (signed.result.kind !== "rejected") kept.current = signed;
      }
      const { result, version } = signed;
      if (result.kind === "rejected")
        failed = `You rejected it in ${wallet.brand ?? "your wallet"}. Nothing was sent.`;
      const answer = await aomi.account.protection.submitCommit(
        id,
        version,
        result,
      );
      kept.current = undefined;
      setSecond(answer.next && { commit: id, version, seen, ask: answer.next });
      if (!answer.next) await again();
    } catch (caught) {
      const code = protectionCode(caught);
      const refused =
        caught instanceof Moved ||
        (caught instanceof AomiApiError && caught.status < 500);
      if (!refused && kept.current)
        failed =
          code === "commit_chain_changing"
            ? refusal(caught, owner.chain)
            : "Aomi didn’t get your signature. Try again, you don’t sign twice.";
      else {
        kept.current = undefined;
        setSecond(undefined);
        const now = await again();
        if (
          code === "commit_owner_signature_expired" ||
          code === "protection_expired"
        )
          setLate(true);
        else
          failed ??=
            caught instanceof Moved ||
            code === "commit_version_conflict" ||
            code === "commit_owner_signature_not_needed"
              ? now
              : refusal(caught, owner.chain);
      }
    } finally {
      busy.current = false;
      setSigning(false);
      setError(failed);
    }
  };

  return {
    ...wallet,
    /** Signed once, and a second one is left. */
    label: next ? "Sign 2 of 2" : undefined,
    error: error ?? wallet.error,
    status: late ? "Your signature came too late. Sign it again." : undefined,
    signing,
    sign,
  };
}
