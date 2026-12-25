import { cn } from "@/lib/cn";

/** One piece of text, one digit per line, so the strip costs one node. */
const STRIP = [..."0123456789"].join("\n");

/**
 * A number that changes while you look at it: only the digits that changed
 * turn. For the one figure a page is about and for live counts. Numbers in
 * tables stay still.
 */
export function RollingNumber({
  value,
  className,
}: {
  /** Already formatted, e.g. "$1,204.18". */
  value: string | number;
  className?: string;
}) {
  const text = String(value);
  return (
    <span className={cn("relative tabular-nums", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="inline-flex">
        {[...text].map((char, i) => {
          // Counted from the right, so $999 becoming $1,000 keeps its cents.
          const place = text.length - i;
          return /\d/.test(char) ? (
            <span key={place} className="h-[1lh] overflow-hidden">
              <span
                className="ease-aomi duration-slow block whitespace-pre transition-transform motion-reduce:transition-none"
                style={{
                  transform: `translateY(${-Number(char)}lh)`,
                  transitionDelay: `${place * 18}ms`,
                }}
              >
                {STRIP}
              </span>
            </span>
          ) : (
            <span key={place} className="whitespace-pre">
              {char}
            </span>
          );
        })}
      </span>
    </span>
  );
}
