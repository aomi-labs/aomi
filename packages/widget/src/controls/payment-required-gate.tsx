"use client";

import { Invite, useOnboarding } from "@/frame/onboarding";
import { useState } from "react";
import { useNotification } from "@aomi-labs/react";
import { XIcon } from "@/icons/ui-icons";
import { useAccountCredits } from "@/account/use-account-credits";
import { CreditCheckoutDialog } from "@/account/usage/credits/credit-checkout-dialog";
import { cn } from "@/lib/cn";
import { testIds } from "@/test-ids";

export function PaymentRequiredGate() {
  const { notifications, dismissNotification } = useNotification();
  const paymentNotification = notifications.find(
    (notification) => notification.kind === "payment_required",
  );

  if (!paymentNotification) return null;

  return (
    <div
      className="aui-credit-gate mx-auto flex w-full max-w-[var(--thread-max-width)] items-center gap-2 px-4 py-2"
      data-testid={testIds.paygate}
    >
      <CreditNotice
        guestAllowanceExhausted={paymentNotification.guestAllowanceExhausted}
        onPaid={() => dismissNotification(paymentNotification.id)}
      />
      <button
        type="button"
        className="text-aomi-muted hover:bg-aomi-hover ml-auto rounded-full p-1"
        aria-label="Dismiss"
        onClick={() => dismissNotification(paymentNotification.id)}
      >
        <XIcon className="size-4" />
      </button>
    </div>
  );
}

const ignoreInvite = () => {};

export function CreditNotice({
  onPaid,
  active = true,
  guestAllowanceExhausted = false,
}: {
  onPaid?: () => void;
  active?: boolean;
  guestAllowanceExhausted?: boolean;
}) {
  const onboarding = useOnboarding();
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paid, setPaid] = useState(false);
  if (onboarding || guestAllowanceExhausted)
    return (
      <div
        role="status"
        className={cn(
          "text-aomi-muted flex flex-wrap items-center",
          onboarding
            ? "type-body gap-x-4 gap-y-3 [&>.aui-guest-invite]:mt-0"
            : "type-control gap-2",
        )}
      >
        <span>
          {onboarding &&
            guestAllowanceExhausted &&
            "Your free allowance can’t cover the next step. "}
          Sign in to check your credits and continue.
        </span>
        {active && (
          <Invite exhausted onInvite={onboarding?.onInvite ?? ignoreInvite} />
        )}
      </div>
    );
  return (
    <div
      className="type-control text-aomi-muted flex flex-wrap items-baseline gap-x-2 gap-y-1"
      role="status"
    >
      <span>
        {paid
          ? "Funds added. You can try again."
          : "There aren’t enough credits for this request."}
      </span>
      {active && !paid && (
        <button
          type="button"
          className="rounded-pill bg-aomi-action-tonal text-aomi-action-tonal-ink hover:bg-aomi-action-tonal-hover px-3 py-1 font-medium"
          onClick={() => setCheckoutOpen(true)}
        >
          Add funds
        </button>
      )}
      {checkoutOpen && (
        <Checkout
          onClose={() => setCheckoutOpen(false)}
          onPaid={() => {
            setCheckoutOpen(false);
            setPaid(true);
            onPaid?.();
          }}
        />
      )}
    </div>
  );
}

function Checkout({
  onClose,
  onPaid,
}: {
  onClose: () => void;
  onPaid: () => void;
}) {
  const position = useAccountCredits();
  return (
    <CreditCheckoutDialog
      open
      onClose={onClose}
      onSuccess={async () => {
        await position.refetch();
        onPaid();
      }}
    />
  );
}
