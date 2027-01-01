import { useRef, useState } from "react";
import {
  AomiApiError,
  PROTECTION_ERROR_CODES as CODES,
  type AomiProtection,
  type AomiProtectionPlan,
  type AomiProtectionPrepare,
  type AomiSignResult,
} from "@aomi-labs/client";
import type { useShellAomi } from "@/account/transport";
import { usePayloadSigner } from "./use-payload-signer";
import { isTooLargeForWallet } from "@/wallet/runtime/svm/signing-errors";
import {
  currentStep,
  protectionCode,
  protectionFailure,
  sameStep,
} from "./protection-model";

/** A signature takes a moment: one this close to its end is made again. */
const MARGIN = 10;

export type ProtectionAction = AomiProtectionPrepare["action"];
type Kept = { plan: string; step: string; result: AomiSignResult };

/** The wallet could not sign; its own words. */
class WalletError extends Error {
  constructor(cause: unknown) {
    super(
      isTooLargeForWallet(cause)
        ? "This change is too large for this wallet. Change fewer rules at once."
        : cause instanceof Error
          ? cause.message
          : String(cause),
      { cause },
    );
  }
}

/**
 * One signature after another over one plan. A plan without an `id` is only a
 * preview: the first click makes it, so closing before that leaves nothing
 * open. Each call of `sign` is one click and asks for at most one signature.
 */
export function useSigning({
  aomi,
  walletId,
  plan,
  action,
  read,
  onPlan,
}: {
  aomi: ReturnType<typeof useShellAomi>;
  walletId: string;
  plan: AomiProtectionPlan | null;
  /** What a preview becomes. */
  action: ProtectionAction | null;
  read: () => Promise<AomiProtection | null>;
  onPlan: (plan: AomiProtectionPlan) => void;
}) {
  const ask = usePayloadSigner();
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string>();
  // Outlives the popup: closing it does not take back the wallet's question.
  const busy = useRef(false);
  // Signed, but Aomi never got it. The next click sends it, and asks nothing.
  const kept = useRef<Kept>(undefined);

  const prepare = async (next: ProtectionAction) => {
    const protection = await read();
    if (!protection)
      throw new Error("This wallet has no protection to change.");
    return aomi.account.protection.prepare(walletId, {
      revision: protection.revision,
      action: next,
    });
  };

  const sign = async () => {
    if (busy.current || !plan) return;
    busy.current = true;
    setSigning(true);
    setError(undefined);
    let failed: string | undefined;
    try {
      let now = plan;
      const live =
        now.id && now.next && now.next.valid_until > Date.now() / 1000 + MARGIN;
      if (!live && kept.current?.plan !== now.id) {
        const before = currentStep(now);
        now = await prepare(now.id ? { kind: "continue" } : action!);
        onPlan(now);
        // Never a signature for something the person has not read.
        if (now.next && !sameStep(before, currentStep(now)))
          failed = "This changed. Check it again.";
      }
      const { id, next } = now;
      if (failed || !id || !next) return;
      const held = kept.current;
      const result =
        held?.plan === id && held.step === next.step
          ? held.result
          : await ask(next).catch((caught: unknown) => {
              throw new WalletError(caught);
            });
      const answer = { plan: id, step: next.step, result };
      if (result.kind === "rejected") {
        // Nothing was signed, whether Aomi hears of it or not.
        failed = "You rejected it. Nothing was signed.";
        onPlan(await aomi.account.protection.submit(walletId, answer));
        failed = undefined;
        return;
      }
      kept.current = answer;
      const after = await aomi.account.protection.submit(walletId, answer);
      kept.current = undefined;
      onPlan(after);
      if (!after.next) await read().catch(() => undefined);
    } catch (caught) {
      failed ??= await explain(caught);
    } finally {
      busy.current = false;
      setSigning(false);
      setError(failed);
    }
  };

  /** What went wrong, after reading what is true now. */
  const explain = async (caught: unknown) => {
    const refused = caught instanceof AomiApiError && caught.status < 500;
    if (!refused && kept.current)
      return "Aomi didn’t get your signature. Try again, you don’t sign twice.";
    kept.current = undefined;
    if (caught instanceof WalletError) return caught.message;
    switch (protectionCode(caught)) {
      // The same signature is asked again, never by itself.
      case CODES.expired:
        await prepare({ kind: "continue" }).then(onPlan, () => undefined);
        break;
      case CODES.planNotFound:
      case CODES.planReplaced:
      case CODES.stepSigned: {
        const open = await read().then(
          (protection) => protection?.open,
          () => null,
        );
        if (open) onPlan(open);
      }
    }
    return protectionFailure(caught);
  };

  return { signing, error, sign, clear: () => setError(undefined) };
}
