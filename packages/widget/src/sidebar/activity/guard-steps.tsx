import type { DisplayChip } from "@aomi-labs/client";
import {
  CheckCircleIcon,
  GasPumpIcon,
  InfoIcon,
  QuestionIcon,
} from "@/icons/ui-icons";
import {
  AGENT_WALLET,
  sameAccount,
  walletName,
} from "@/account/account-management/wallet-model";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { FactRow, type CheckPart } from "./check-line";
import {
  formatFeeSummary,
  type ReviewedRequest,
  type Simulation,
} from "./presentation";
import { svmTransactionLabel } from "./transaction-label";

/** How much of a request the guards check. */
export type Coverage = "full" | "partial" | "none";

const COVERAGE: Record<Coverage, { part: CheckPart; layers: 0 | 2 | 3 }> = {
  full: {
    part: { full: "Full coverage", short: "Full", tone: "success" },
    layers: 3,
  },
  partial: {
    part: { full: "Partial coverage", short: "Partial", tone: "plain" },
    layers: 2,
  },
  none: {
    part: { full: "No coverage", short: "None", tone: "muted" },
    layers: 0,
  },
};

export function coverageOf(request: ReviewedRequest): Coverage {
  const coverage = request.transactionSafety?.assessment.coverage;
  return coverage === "supported"
    ? "full"
    : coverage === "partial"
      ? "partial"
      : "none";
}

export const coveragePart = (coverage: Coverage) => COVERAGE[coverage];

/** A step's action: the first word of its label ("Approve USDC for Aave"). */
const stepName = (label: string) => /^[A-Z][a-z]+(?=\s|$)/.exec(label)?.[0];

/** `aomi/aave: adapter_unverified` reads without its code. */
const said = (message: string) =>
  message.replace(/:\s*[a-z0-9]+(_[a-z0-9]+)+$/, "");

const unsupported = ({ code }: { code: string }) =>
  code.startsWith("unsupported_");

/** The person's own wallet an address belongs to, as a sentence names it. */
function ownWallet(address: string, wallets: readonly WalletRow[]) {
  const row = wallets.find((held) => sameAccount(held.address, address));
  return (
    row &&
    (row.kind === "agent"
      ? `To ${row.label || AGENT_WALLET}, your agent wallet`
      : `To ${walletName(row)}, your wallet`)
  );
}

/** One line per step: what the guards made sure of, or what they leave out. */
export function GuardSteps({
  request,
  recipient,
  wallets,
}: {
  request: ReviewedRequest;
  /** A plain send's recipient. */
  recipient?: DisplayChip;
  wallets: readonly WalletRow[];
}) {
  const assessment = request.transactionSafety?.assessment;
  const labels =
    request.type === "execute_evm"
      ? request.transactions.map(({ label }) => label)
      : request.type === "execute_svm"
        ? request.transactions.map((tx) => svmTransactionLabel(tx, ""))
        : assessment
          ? ["Message"]
          : [];
  const own =
    recipient && "address" in recipient && recipient.address
      ? ownWallet(recipient.address, wallets)
      : undefined;
  const none = coverageOf(request) === "none";
  return labels.map((label, index) => {
    const about = ({ operationIds }: { operationIds: string[] }) =>
      operationIds.includes(String(index));
    const left = assessment?.limitations.filter(about) ?? [];
    const says = [
      ...new Set(
        // Saved reviews from before the checks were listed have none.
        assessment?.checks?.flatMap((check) =>
          about(check) && check.state === "complete" && check.says
            ? check.says
            : [],
        ),
      ),
    ].join(", ");
    const covered = Boolean(assessment) && !none && !left.length;
    const name = stepName(label);
    const unknown = left.some(unsupported) || (none && !left.length);
    // A send to your own wallet says so before what no guard knows.
    const missing =
      own && name === "Send"
        ? own
        : !assessment
          ? "Not checked"
          : unknown
            ? "No package knows it"
            : [...new Set(left.map(({ message }) => said(message)))].join(", ");
    return (
      <FactRow
        key={index}
        icon={
          covered ? CheckCircleIcon : unknown && !own ? QuestionIcon : InfoIcon
        }
        tone={covered ? "success" : "muted"}
        label={name ?? "Contract"}
        title={label.split("\n")[0]}
        value={covered ? says : missing}
      />
    );
  });
}

/** What the simulation says the request costs. */
export function GasRow({ simulation }: { simulation: Simulation }) {
  const { gas, fees, networkFee } = simulation;
  const value = gas?.units
    ? `${Number(gas.units).toLocaleString("en-US")} units`
    : (formatFeeSummary(fees) ?? networkFee);
  return value ? (
    <FactRow icon={GasPumpIcon} label="Gas" value={value} />
  ) : null;
}
