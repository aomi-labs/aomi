import type { PlanRow } from "@aomi-labs/client/trace";
import { cn } from "@/lib/cn";

/** "USDC" after an amount, set smaller so the figure keeps its line. */
const UNIT = /(?<=\d) [A-Za-z]{2,6}$/;

/** The reply writes a plan, so nothing proves its asset, side or venue. */
export const ESTIMATE = "Research estimate. Not a quote or an order.";

/** The plan's figures in one card, a big number per cell. */
export function PlanCards({ rows }: { rows: PlanRow[] }) {
  return (
    <figure className="my-4">
      <dl
        data-reply-plan
        className={cn(
          "border-aomi-border bg-aomi-raised rounded-card divide-aomi-border-soft m-0 grid grid-cols-1 divide-y border sm:divide-x sm:divide-y-0",
          rows.length === 2 && "sm:grid-cols-2",
          rows.length === 3 && "sm:grid-cols-3",
        )}
      >
        {rows.map(({ label, value, note }) => (
          <div key={label} className="flex min-w-0 flex-col px-4 py-3">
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
      <figcaption className="type-meta text-aomi-muted mt-2">
        {ESTIMATE}
      </figcaption>
    </figure>
  );
}
