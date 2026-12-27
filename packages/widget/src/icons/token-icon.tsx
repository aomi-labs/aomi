import { cn } from "@/lib/cn";
import { maskStyle, useIcon } from "./package-mark";

/** Type size in the 24-unit box by how many characters the disc holds:
 * two at most, so they still read at chip size (14px). */
const GENERIC_SIZE = [13, 13, 12] as const;

const XML = { "&": "&amp;", "<": "&lt;", ">": "&gt;" } as const;

/** The generic disc for `text` as an SVG mask: the disc faint, the
 * characters solid, both in the one ink the mask is painted with. */
const genericMark = (text: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill-opacity=".24"/><text x="12" y="12" dy=".35em" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="600" font-size="${GENERIC_SIZE[[...text].length]}">${text.replace(/[&<>]/g, (c) => XML[c as keyof typeof XML])}</text></svg>`,
  )}`;

/**
 * A token with no mark of its own, or one that fails to load: a neutral disc
 * with the first two characters of its symbol ("?" without one), the way
 * wallets draw an unknown token; one ink, like every mark.
 */
function GenericMark({
  symbol,
  className,
}: {
  symbol?: string;
  className?: string;
}) {
  const text = [...(symbol?.trim() || "?")]
    .slice(0, GENERIC_SIZE.length - 1)
    .join("");
  return (
    <span
      aria-hidden="true"
      data-token-mark="generic"
      data-token-symbol={text}
      className={cn("inline-block shrink-0 bg-current", className)}
      style={maskStyle(genericMark(text))}
    />
  );
}

/** The badge's box, at the bottom-right corner, small enough that the main
 * mark stays readable at chip size (14px), and the ring cut around it out of
 * the main mark, so the badge sits on the background (about 1px at 14px). */
const BADGE = "40%";
const GAP = "radial-gradient(27% 27% at 80% 80%, transparent 98%, #000 100%)";

/**
 * A token's mark, drawn the way a package's is (`PackageMark`): its
 * monochrome SVG as a CSS mask in `currentColor`, no frame; the generic disc
 * with its `symbol`'s first characters when it has none or it fails to load.
 * A derivative (USDC.e, aUSDC) also passes `badgeUrl`, the mark of where it
 * comes from (its bridge or protocol): it sits small at the bottom-right,
 * with a gap cut out of the main mark.
 */
export function TokenIcon({
  iconUrl,
  badgeUrl,
  symbol,
  className,
}: {
  iconUrl?: string | null;
  badgeUrl?: string | null;
  symbol?: string;
  className?: string;
}) {
  const { url, loading } = useIcon(iconUrl);
  const { url: badge } = useIcon(badgeUrl);
  if (!url) return <GenericMark symbol={symbol} className={className} />;
  const main = maskStyle(url);
  return (
    <span
      aria-hidden="true"
      data-token-mark={url}
      data-token-badge={badge ?? undefined}
      data-mark-loading={loading}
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
          className="absolute right-0 bottom-0 bg-current"
          style={{ ...maskStyle(badge), width: BADGE, height: BADGE }}
        />
      ) : null}
    </span>
  );
}
