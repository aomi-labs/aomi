"use client";

import { useState } from "react";
import { useNotification } from "@aomi-labs/react";
import { CheckCircleIcon, WalletIcon, XIcon } from "@/icons/ui-icons";
import { useAccountCredits } from "@/account/use-account-credits";
import { CreditCheckoutDialog } from "@/account/usage/credits/credit-checkout-dialog";
import { testIds } from "@/test-ids";

export function PaymentRequiredGate() {
  const { notifications, dismissNotification } = useNotification();
  const paymentNotification = notifications.find(
    (notification) => notification.kind === "payment_required",
  );

  if (!paymentNotification) return null;

  return (
    <div
      className="mx-auto flex w-full max-w-[var(--thread-max-width)] items-center gap-2 px-4 py-2"
      data-testid={testIds.paygate}
    >
      <CreditNotice
        onPaid={() => dismissNotification(paymentNotification.id)}
      />
      <button
        type="button"
        className="text-aomi-muted hover:text-aomi-fg ml-auto p-1"
        aria-label="Dismiss"
        onClick={() => dismissNotification(paymentNotification.id)}
      >
        <XIcon className="size-4" />
      </button>
    </div>
  );
}

export function CreditNotice({
  onPaid,
  active = true,
}: {
  onPaid?: () => void;
  active?: boolean;
}) {
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paid, setPaid] = useState(false);
  return (
    <div className="type-control text-aomi-muted" role="status">
      <span>
        {paid ? (
          <CheckCircleIcon
            aria-hidden
            className="text-aomi-success mr-1.5 inline size-3.5"
          />
        ) : (
          <WalletIcon
            aria-hidden
            className="text-aomi-warning mr-1.5 inline size-3.5"
          />
        )}
        {paid
          ? "Funds added. You can try again."
          : "There aren’t enough credits for this request."}
      </span>
      {active && !paid && (
        <button
          type="button"
          className="text-aomi-accent ml-2 font-medium whitespace-nowrap hover:underline"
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
