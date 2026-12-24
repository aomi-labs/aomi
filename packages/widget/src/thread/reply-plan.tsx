import { cn } from "@/lib/cn";

export type PlanRow = { label: string; value: string; note?: string };

/** Cuts a token amount to what a card can show. Never rounds it up. */
const short = (value: string) =>
  value.replace(
    /^(~?)([1-9][\d,]*)\.(\d+)(?= [A-Za-z])/,
    (_, about: string, whole: string, cents: string) =>
      `${about}${whole}.${cents.slice(0, whole.length > 2 ? 2 : 4)}`,
  );

/** Up to three "label | value | note" lines. A malformed plan draws nothing. */
export function planRows(body: string): PlanRow[] {
  // Plan cards and the sign-in sheet both render plain text. Decode only
  // a simple currency symbol, leaving other markup for validation below.
  const lines = body
    .replace(/\{\{asset:([A-Za-z0-9][A-Za-z0-9._-]{0,15})\}\}/g, "$1")
    .split("\n")
    .filter((line) => line.trim());
  const rows = lines.map((line) => {
    const [label = "", value = "", note, ...rest] = line
      .split("|")
      .map((part) => part.trim());
    return !rest.length &&
      label.length <= 40 &&
      value.length <= 16 &&
      label &&
      value &&
      !/[<>{}]/.test(line)
      ? { label, value: short(value), note: note || undefined }
      : null;
  });
  return rows.length <= 3 && rows.every((row) => row !== null) ? rows : [];
}

/** "USDC" after an amount, set smaller so the figure keeps its line. */
const UNIT = /(?<=\d) [A-Za-z]{2,6}$/;

/** The plan's figures, one big number per card. */
export function PlanCards({ rows }: { rows: PlanRow[] }) {
  return (
    <div className="@container my-4">
      <dl
        data-reply-plan
        className={cn(
          "m-0 grid grid-cols-1 gap-2",
          rows.length === 2 && "@[26rem]:grid-cols-2",
          rows.length === 3 && "@[36rem]:grid-cols-3",
        )}
      >
        {rows.map(({ label, value, note }) => (
          <div
            key={label}
            className="border-aomi-border bg-aomi-bg rounded-card flex min-w-0 flex-col border px-4 py-3"
          >
            <dt className="type-meta text-aomi-muted">{label}</dt>
            <dd className="m-0 min-w-0">
              <span className="type-amount block [overflow-wrap:anywhere]">
                {value.replace(UNIT, "")}
                <span className="type-body tracking-normal">
                  {UNIT.exec(value)?.[0]}
                </span>
              </span>
              {note && (
                <span className="type-meta text-aomi-muted block">{note}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
