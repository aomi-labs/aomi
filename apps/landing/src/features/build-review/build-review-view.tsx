import type { ReactNode } from "react";
import {
  formatAtomic,
  isFree,
  type BuildLine,
  type BuildPolicy,
  type BuildPreview,
  type BuildPrice,
  type BuildState,
  type ReviewError,
} from "./build-review-api";
import {
  ArrowSquareOutIcon,
  CheckCircleIcon,
  ClockIcon,
  ShieldCheckIcon,
  ShieldWarningIcon,
  WarningCircleIcon,
} from "./icons";

/** A transaction the connected wallet already sent, by its index in the Build. */
export type SentTx = { index: number; hash: string; href?: string };

export interface BuildReviewViewProps {
  build: BuildPreview;
  /** "Base", "Solana", … */
  chainLabel: string;
  /** Milliseconds, for the expiry line. */
  now: number;
  sent?: readonly SentTx[];
  error?: ReviewError | null;
  /** The Pay and sign controls, owned by the page. */
  actions?: ReactNode;
}

const STATE_LABEL: Record<BuildState, string> = {
  ready: "Ready",
  purchased: "Paid",
  committed: "Committed",
  expired: "Expired",
};

const STATE_TONE: Record<BuildState, string> = {
  ready: "bg-aomi-accent-tint text-aomi-accent-strong",
  purchased: "bg-aomi-success-tint text-aomi-success",
  committed: "bg-aomi-success-tint text-aomi-success",
  expired: "bg-aomi-surface-2 text-aomi-muted",
};

/** One Build: every transaction, aggregate effects and fees, the price, the policy verdict. */
export function BuildReviewView({
  build,
  chainLabel,
  now,
  sent = [],
  error,
  actions,
}: BuildReviewViewProps) {
  return (
    <article
      className="aomi-section-stack w-full"
      aria-labelledby="build-review-title"
    >
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="build-review-title" className="type-title-page">
            Review this Build
          </h1>
          <span
            className={`rounded-chip px-2 py-0.5 type-label ${STATE_TONE[build.state] ?? STATE_TONE.expired}`}
            data-testid="build-state"
          >
            {STATE_LABEL[build.state] ?? build.state}
          </span>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 type-meta text-aomi-muted">
          <span>{chainLabel}</span>
          <span className="inline-flex items-center gap-1">
            <ClockIcon aria-hidden className="size-3.5" />
            {expiryText(build.expires_at, now)}
          </span>
          <span className="type-address break-all">{build.id}</span>
        </p>
        {build.sender ? (
          <p className="type-meta text-aomi-muted">
            Simulated for{" "}
            <span className="type-address break-all" data-testid="build-sender">
              {build.sender}
            </span>
            . Sign with that wallet.
          </p>
        ) : null}
      </header>

      <section className="aomi-section-body" aria-labelledby="build-txs">
        <h2 id="build-txs" className="type-section-page">
          {build.txs.length === 1
            ? "1 transaction"
            : `${build.txs.length} transactions`}
        </h2>
        <ol className="flex flex-col divide-y divide-aomi-border rounded-card border border-aomi-border">
          {build.txs.map((tx, index) => {
            const done = sent.find((item) => item.index === index);
            return (
              <li key={index} className="flex flex-col gap-2 aomi-row-padding">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 shrink-0 rounded-chip bg-aomi-surface-2 px-1.5 type-meta text-aomi-muted tabular-nums">
                    {index + 1}
                  </span>
                  <p className="min-w-0 flex-1 type-row break-words">
                    {tx.summary}
                  </p>
                  {done ? (
                    <CheckCircleIcon
                      aria-label="Sent"
                      className="size-5 shrink-0 text-aomi-success"
                    />
                  ) : null}
                </div>
                {done ? <SentHash tx={done} /> : null}
              </li>
            );
          })}
        </ol>
      </section>

      {build.effects ? (
        <Lines
          title="Effects"
          lines={[...build.effects.balances, ...build.effects.approvals]}
        />
      ) : null}
      {build.fees ? (
        <Lines
          title="Fees"
          lines={
            build.fees.gas
              ? [build.fees.gas, ...build.fees.fees]
              : build.fees.fees
          }
        />
      ) : null}

      <section className="aomi-section-body" aria-labelledby="build-price">
        <h2 id="build-price" className="type-section-page">
          Price
        </h2>
        <Price price={build.price} />
      </section>

      <section className="aomi-section-body" aria-labelledby="build-policy">
        <h2 id="build-policy" className="type-section-page">
          Wallet policy
        </h2>
        <Policy policy={build.policy} />
      </section>

      {error ? <ReviewErrorPanel error={error} /> : null}
      {actions}
    </article>
  );
}

function Lines({ title, lines }: { title: string; lines: BuildLine[] }) {
  if (!lines?.length) return null;
  return (
    <div className="pl-9">
      <p className="type-label text-aomi-muted">{title}</p>
      <ul className="flex flex-col gap-0.5 type-meta">
        {lines.map((line, index) => (
          <li key={index} className="break-words">
            {describeLine(line)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SentHash({ tx }: { tx: SentTx }) {
  const label = `${tx.hash.slice(0, 10)}…${tx.hash.slice(-6)}`;
  return (
    <p className="pl-9 type-meta text-aomi-muted">
      {tx.href ? (
        <a
          href={tx.href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 type-address text-aomi-accent underline-offset-2 hover:underline"
        >
          {label}
          <ArrowSquareOutIcon aria-hidden className="size-3.5" />
        </a>
      ) : (
        <span className="type-address">{label}</span>
      )}
    </p>
  );
}

function Price({ price }: { price: BuildPrice }) {
  if (isFree(price))
    return (
      <p className="type-row" data-testid="build-price">
        Free
      </p>
    );
  return (
    <div className="flex flex-col gap-1">
      <p className="type-amount" data-testid="build-price">
        {formatAtomic(price.amount_atomic)} {price.asset}
      </p>
      {price.quantity && price.unit ? (
        <p className="type-meta text-aomi-muted">
          {price.quantity} {price.unit}
          {price.rate
            ? ` at ${price.rate} ${price.asset} per ${price.unit}`
            : ""}
        </p>
      ) : null}
      <p className="type-meta text-aomi-muted">
        Charged once for this Build. Paying again returns the same transactions.
      </p>
    </div>
  );
}

function Policy({ policy }: { policy: BuildPolicy | null }) {
  if (!policy)
    return (
      <p className="type-meta text-aomi-muted">
        No wallet policy applies. You sign every transaction yourself.
      </p>
    );
  if (policy.passes)
    return (
      <p className="flex items-center gap-2 type-row text-aomi-success">
        <ShieldCheckIcon aria-hidden className="size-5 shrink-0" />
        Passes{" "}
        {policy.wallet ? `the rules of ${policy.wallet}` : "the wallet's rules"}
      </p>
    );
  return (
    <div className="flex flex-col gap-1 rounded-card bg-aomi-warning-tint aomi-row-padding text-aomi-warning-ink">
      <p className="flex items-center gap-2 type-row">
        <ShieldWarningIcon aria-hidden className="size-5 shrink-0" />
        Blocked by{" "}
        {policy.wallet ? `the rules of ${policy.wallet}` : "a wallet rule"}
      </p>
      {policy.blocked_by?.length ? (
        <ul className="list-disc pl-6 type-meta">
          {policy.blocked_by.map((rule, index) => (
            <li key={index}>{describeLine(rule)}</li>
          ))}
        </ul>
      ) : null}
      {policy.fix ? <p className="type-meta">{policy.fix}</p> : null}
    </div>
  );
}

/** The API's `{code, reason, fix}`, as the person reads it. */
export function ReviewErrorPanel({ error }: { error: ReviewError }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-card bg-aomi-danger-tint aomi-row-padding"
    >
      <WarningCircleIcon
        aria-hidden
        className="mt-0.5 size-5 shrink-0 text-aomi-danger"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="type-row">{error.reason}</p>
        {error.fix ? (
          <p className="type-meta text-aomi-muted">{error.fix}</p>
        ) : null}
        <p className="type-address text-aomi-muted">{error.code}</p>
      </div>
    </div>
  );
}

/** A sentence as is; a record by its `summary`, else its fields. */
export function describeLine(line: BuildLine): string {
  if (typeof line === "string") return line;
  if (!line || typeof line !== "object") return String(line);
  if (typeof line.summary === "string") return line.summary;
  return Object.entries(line)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(
      ([key, value]) =>
        `${key.replaceAll("_", " ")}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`,
    )
    .join(" · ");
}

export function expiryText(expiresAt: number, now: number): string {
  const seconds = Math.round(expiresAt - now / 1000);
  if (seconds <= 0) return "Expired";
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, size] of steps)
    if (seconds >= size)
      return `Expires ${format.format(Math.round(seconds / size), unit)}`;
  return `Expires ${format.format(seconds, "second")}`;
}
