import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { useIcon } from "./package-mark";

/** A token with no mark, or one that fails to load: a plain ring. */
const DEFAULT_MARK = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20m0 2.6a7.4 7.4 0 1 0 0 14.8 7.4 7.4 0 0 0 0-14.8"/></svg>',
)}`;

/** The badge's box, at the bottom-right corner, small enough that the main
 * mark stays readable at chip size (14px), and the ring cut around it out of
 * the main mark, so the badge sits on the background (about 1px at 14px). */
const BADGE = "40%";
const GAP = "radial-gradient(27% 27% at 80% 80%, transparent 98%, #000 100%)";

const mask = (url: string): CSSProperties => ({
  maskImage: `url(${JSON.stringify(url)})`,
  maskSize: "contain",
  maskRepeat: "no-repeat",
  maskPosition: "center",
});

/**
 * A token's mark, drawn the way a package's is (`PackageMark`): its
 * monochrome SVG as a CSS mask in `currentColor`, no frame; a plain ring when
 * it has none or it fails to load. A derivative (USDC.e, aUSDC) also passes
 * `badgeUrl`, the mark of where it comes from (its bridge or protocol): it
 * sits small at the bottom-right, with a gap cut out of the main mark.
 */
export function TokenIcon({
  iconUrl,
  badgeUrl,
  className,
}: {
  iconUrl?: string | null;
  badgeUrl?: string | null;
  className?: string;
}) {
  const url = useIcon(iconUrl) ?? DEFAULT_MARK;
  const badge = useIcon(badgeUrl);
  const main = mask(url);
  return (
    <span
      aria-hidden="true"
      data-token-mark={url === DEFAULT_MARK ? "default" : url}
      data-token-badge={badge ?? undefined}
      className={cn("relative inline-block shrink-0", className)}
    >
      <span
        className="absolute inset-0 bg-current"
        style={
          badge
            ? {
                ...main,
                maskImage: `${GAP}, ${main.maskImage}`,
                maskSize: `100% 100%, contain`,
                maskComposite: "intersect",
              }
            : main
        }
      />
      {badge ? (
        <span
          className="absolute bottom-0 right-0 bg-current"
          style={{ ...mask(badge), width: BADGE, height: BADGE }}
        />
      ) : null}
    </span>
  );
}
