import { cn } from "@/lib/cn";
import { useIcon } from "./package-mark";

/** How much of the coin its mark spans. */
const MARK = "60%";

/** The generic coin's mark: a rim, so an unknown token still reads as a coin. */
const RIM = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="#000" stroke-width="3"/></svg>',
)}`;

/**
 * Every token's one shape: a round coin in `currentColor` with the token's
 * mark (`iconUrl`, the host's monochrome SVG) knocked out of it, the same
 * size and mask for every token; a token with no mark, or one that fails to
 * load, gets the generic coin.
 */
export function TokenCoin({
  iconUrl,
  className,
}: {
  iconUrl?: string | null;
  className?: string;
}) {
  const url = useIcon(iconUrl) ?? RIM;
  return (
    <span
      aria-hidden="true"
      data-token-coin={url === RIM ? "generic" : url}
      className={cn("inline-block shrink-0 rounded-full bg-current", className)}
      style={{
        maskImage: `url(${JSON.stringify(url)}), linear-gradient(#000 0 0)`,
        maskSize: `${MARK} ${MARK}, 100% 100%`,
        maskPosition: "center",
        maskRepeat: "no-repeat",
        maskComposite: "exclude",
      }}
    />
  );
}
