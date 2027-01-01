"use client";

import { useRef, useState } from "react";
import {
  AomiApiError,
  type AomiSignResult,
  type AomiToSignNow,
  type CommitHandle,
  type CommitView,
} from "@aomi-labs/client";
import {
  protectionCode,
  protectionFailure,
} from "@/account/protection/protection-model";
import { useOwnerWallet } from "@/account/protection/use-owner-wallet";
import { usePayloadSigner } from "@/account/protection/use-payload-signer";
import { useShellAomi } from "@/account/transport";
import { refusedSigned } from "@/sidebar/activity/presentation";
import { walletKey } from "@/wallet/wallet-utils";

/** A signature takes a moment: one this close to its end is made again. */
const MARGIN = 10;
/** What to sign is no longer what the card shows. */
class Moved extends Error {}
type Kept = { commit: string; version: number; result: AomiSignResult };

/**
 * The commit of a batch the owner signs now, and where it is among them. An EVM
 * batch is one operation, so one signature stands for all of it.
 */
export function ownerLeg({ batch }: Pick<CommitHandle, "batch">) {
  const at = batch.findIndex(
    ({ state, owner_sign }) => state === "awaiting_approval" && owner_sign,
  );
  const commit = batch[at] as CommitView | undefined;
  return {
    commit,
    label:
      batch.length > 1 && commit?.chain_family !== "evm"
        ? `Sign ${at + 1} of ${batch.length}`
        : undefined,
  };
}

/**
 * A trade the chain wants the owner's own signature for (`owner_sign`). Aomi
 * makes what is signed when the button is clicked, and one click asks for one
 * signature.
 */
export function useOwnerSign(
  commit: CommitView | undefined,
  refresh: () => Promise<unknown>,
) {
  const aomi = useShellAomi();
  const ask = usePayloadSigner();
  const owner =
    commit?.state === "awaiting_approval" ? commit.owner_sign : undefined;
  const wallet = useOwnerWallet(
    owner && { address: owner.signer, name: owner.name, chain: owner.chain },
  );
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string>();
  const [second, setSecond] = useState<{
    version: number;
    ask: AomiToSignNow;
  }>();
  const busy = useRef(false);
  // Signed, but Aomi never got it. The next click sends it, and asks nothing.
  const kept = useRef<Kept>(undefined);
  if (!commit || !owner) return undefined;

  const id = commit.commit_id;
  const { version } = commit;
  const next =
    second?.version === version &&
    second.ask.valid_until > Date.now() / 1000 + MARGIN
      ? second.ask
      : undefined;
  const again = () => refresh().catch(() => undefined);

  const sign = async () => {
    if (busy.current) return;
    busy.current = true;
    setSigning(true);
    setError(undefined);
    let failed: string | undefined;
    try {
      const held = kept.current;
      let result: AomiSignResult;
      if (held?.commit === id && held.version === version) result = held.result;
      else {
        kept.current = undefined;
        const now =
          next ?? (await aomi.account.protection.prepareCommit(id, version));
        const same = (address: string) =>
          walletKey(owner.chain.startsWith("eip155:") ? "evm" : "svm", address);
        if (
          now.chain !== owner.chain ||
          same(now.signer) !== same(owner.signer)
        )
          throw new Moved();
        try {
          result = await ask(now);
        } catch (caught) {
          failed = caught instanceof Error ? caught.message : String(caught);
          return;
        }
        if (result.kind !== "rejected")
          kept.current = { commit: id, version, result };
      }
      if (result.kind === "rejected")
        failed = `You rejected it in ${wallet.brand ?? "your wallet"}. Nothing was sent.`;
      const answer = await aomi.account.protection.submitCommit(
        id,
        version,
        result,
      );
      kept.current = undefined;
      setSecond(answer.next && { version, ask: answer.next });
      if (!answer.next) await again();
    } catch (caught) {
      const refused =
        caught instanceof Moved ||
        (caught instanceof AomiApiError && caught.status < 500);
      if (!refused && kept.current)
        failed =
          "Aomi didn’t get your signature. Try again, you don’t sign twice.";
      else {
        kept.current = undefined;
        setSecond(undefined);
        failed ??=
          caught instanceof Moved ||
          protectionCode(caught) === "commit_version_conflict"
            ? "This request changed. Review it again."
            : (refusedSigned(protectionCode(caught)) ??
              protectionFailure(caught));
        await again();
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
    signing,
    sign,
  };
}
