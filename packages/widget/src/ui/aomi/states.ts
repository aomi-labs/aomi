import type { StatusTone } from "./status-pill";

export type StateLabel = { label: string; tone?: StatusTone };

/**
 * The one word and tone for each state a transaction, run or helper can be in,
 * wherever it shows. Amber means it waits for the person; grey is no problem.
 */
export const STATES = {
  /** Aomi is building or running it. */
  working: { label: "Working" },
  /** It stops here until the person signs or approves. */
  toSign: { label: "To sign", tone: "warning" },
  /** The wallet is open, or Aomi signs. */
  signing: { label: "Signing…" },
  /** Aomi was refused and goes on by itself; nobody has to do anything. */
  retrying: { label: "Trying again" },
  /** It is out, but not final. */
  confirming: { label: "Confirming" },
  /** A transaction landed. */
  confirmed: { label: "Confirmed", tone: "success" },
  /** A report, run or helper is over. */
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  /** The person said no. */
  rejected: { label: "Rejected" },
  /** The turn ended before anyone was asked to sign it. */
  notSent: { label: "Not sent" },
  /** Nobody answered in time; nothing was sent. */
  expired: { label: "Expired" },
  /** The wallet was asked and what it did is unknown. */
  unknown: { label: "Check your wallet", tone: "warning" },
} satisfies Record<string, StateLabel>;

/** A transaction status as the hosts write it, in the shared words. */
export function transactionState(status: string): StateLabel {
  switch (status) {
    case "needs_signature":
    case "awaiting_signature":
    case "awaiting_approval":
    case "created":
      return STATES.toSign;
    case "submitted":
    case "pending":
    case "broadcast":
    case "inflight":
      return STATES.confirming;
    case "confirmed":
    case "landed":
    case "success":
      return STATES.confirmed;
    case "failed":
    case "reverted":
      return STATES.failed;
    case "rejected":
      return STATES.rejected;
    case "expired":
      return STATES.expired;
    default:
      return {
        label:
          status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " "),
      };
  }
}
