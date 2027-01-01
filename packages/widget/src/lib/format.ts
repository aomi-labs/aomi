/**
 * How Chat and Build write a value: one function per kind, and `–` when there
 * is none. Money, counts and token amounts are sans with `tabular-nums`; only
 * addresses, hashes, ids and code are mono.
 */
import { formatUsd, shownAmount } from "@aomi-labs/client/trace";

export { shortAddress, tokenChainLabel } from "@aomi-labs/client";
export { formatUsd, plural } from "@aomi-labs/client/trace";

const NONE = "–";
type Value = number | null | undefined;
const known = (value: Value): value is number => Number.isFinite(value);

/** A price: cents from $1, more digits below. */
export function formatPrice(usd: number): string {
  if (usd >= 1) return formatUsd(usd);
  if (usd >= 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toPrecision(3)}`;
}

/** A fee or dust, where a fraction of a cent counts: `$0.0064`, `<$0.0001`. */
export function formatSmallUsd(usd: number): string {
  if (usd <= 0 || usd >= 0.01) return formatUsd(usd);
  return usd < 0.0001 ? "<$0.0001" : `$${Number(usd.toFixed(4))}`;
}

/** What something is worth by the current price: `≈ $4.95`, `<$0.0001`. */
export const formatWorth = (usd: number): string =>
  usd < 0.0001 ? formatSmallUsd(usd) : `≈ ${formatSmallUsd(usd)}`;

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** A quantity by the widget's amount rule: four significant digits. */
export function formatAmount(amount: number): string {
  if (!Number.isFinite(amount)) return "?";
  // A spam token's absurd supply ("3.5e+70") stays short: 3.51 × 10⁷⁰.
  if (Math.abs(amount) >= 1e15) {
    const [mantissa, exponent] = amount.toExponential(2).split("e");
    const power = [...String(Number(exponent))]
      .map((digit) => SUPERSCRIPT[Number(digit)])
      .join("");
    return `${mantissa} × 10${power}`;
  }
  const fixed = Math.abs(amount).toFixed(12);
  return `${amount < 0 ? "-" : ""}${shownAmount(fixed)}`;
}

/** A share of one: `5.1%`, `50%`, `<0.1%`. */
export function formatPercent(ratio: Value): string {
  if (!known(ratio)) return NONE;
  if (ratio > 0 && ratio < 0.0005) return "<0.1%";
  return `${Number((ratio * 100).toFixed(1))}%`;
}

/** `+2.40%`, `−0.35 pp`, `0.00%`: signed, and neutral at zero. */
export function formatChange(delta: number, unit: "%" | " pp" = "%"): string {
  const fixed = Math.abs(delta).toFixed(2);
  const sign = Number(fixed) === 0 ? "" : delta > 0 ? "+" : "−";
  return `${sign}${fixed}${unit}`;
}

const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});

/** `1,204`, `3.4M`. */
export function formatCount(count: Value): string {
  if (!known(count)) return NONE;
  return count >= 1e6
    ? compact.format(count)
    : Math.round(count).toLocaleString("en-US");
}

/** Credits to two places, without the word. */
export const formatCredits = (credits: Value): string =>
  known(credits)
    ? credits.toLocaleString("en-US", { maximumFractionDigits: 2 })
    : NONE;

/** `240ms`, `1.2s`, `42s`, `1m 5s`. */
export function formatDuration(seconds: Value): string {
  if (!known(seconds)) return NONE;
  if (seconds < 1) return `${Math.round(seconds * 1000)}ms`;
  if (seconds < 10) return `${Number(seconds.toFixed(1))}s`;
  const total = Math.round(seconds);
  return total < 60 ? `${total}s` : `${Math.floor(total / 60)}m ${total % 60}s`;
}

export const formatMs = (ms: Value): string =>
  formatDuration(known(ms) ? ms / 1000 : null);

/** Unix seconds, or a date string; a plain day (`2026-12-24`) stays that day. */
type At = number | string | null | undefined;

function dateOf(at: At): Date | undefined {
  if (at === null || at === undefined || at === "") return undefined;
  const date = new Date(
    typeof at === "number"
      ? at * 1000
      : /^\d{4}-\d\d-\d\d$/.test(at)
        ? `${at}T00:00`
        : at,
  );
  return Number.isNaN(date.getTime()) ? undefined : date;
}

const clock = (second?: "2-digit") =>
  new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second,
    hourCycle: "h23",
  });
// Built once: every message shows a time, and building one is slow.
const minutes = clock();
const withSeconds = clock("2-digit");

/** The clock everywhere, 24 hours: `08:56`, or `08:56:07` for a log. */
export const formatTime = (at: At, seconds = false): string => {
  const date = dateOf(at);
  return date ? (seconds ? withSeconds : minutes).format(date) : NONE;
};

/** `Dec 24`, with the year when it is not the one of `today`. */
export function formatDate(at: At, today = new Date()): string {
  const date = dateOf(at);
  if (!date) return NONE;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

/** `Dec 2026`. */
export const formatMonth = (at: At): string =>
  dateOf(at)?.toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
  }) ?? NONE;

/** `Dec 24, 21:30`. */
export const formatDateTime = (at: At): string =>
  dateOf(at) ? `${formatDate(at)}, ${formatTime(at)}` : NONE;

/** `just now`, `2 min ago`, `3 h ago`, `2 days ago`, from Unix seconds. */
export function ago(unixSeconds: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round(now / 1000 - unixSeconds));
  if (seconds < 45) return "just now";
  if (seconds < 3_600)
    return `${Math.max(1, Math.round(seconds / 60))} min ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3_600)} h ago`;
  const days = Math.round(seconds / 86_400);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

/** `23 h`, `40 min`, or null once the time has passed. */
export function timeUntil(
  unixSeconds: number,
  now = Date.now(),
): string | null {
  const seconds = unixSeconds - Math.floor(now / 1000);
  if (seconds <= 0) return null;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)} h`;
  return `${Math.max(1, Math.floor(seconds / 60))} min`;
}

/** The first seven hex digits of a commit or a `sha256:` digest. */
export const shortDigest = (digest: string | null | undefined): string =>
  digest ? digest.replace(/^sha256:/, "").slice(0, 7) : NONE;
