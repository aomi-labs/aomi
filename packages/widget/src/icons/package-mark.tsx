import { type CSSProperties, useEffect, useState } from "react";
import { PackageIcon } from "@/icons/ui-icons";

import { cn } from "@/lib/cn";
import { useHostAsset } from "@/lib/widget-storage";

const failed = new Set<string>();

/** An SVG url drawn as a CSS mask, so it paints in `currentColor`. */
export const maskStyle = (url: string): CSSProperties => ({
  maskImage: `url(${JSON.stringify(url)})`,
  maskSize: "contain",
  maskRepeat: "no-repeat",
  maskPosition: "center",
});

/**
 * The icon url, on the Aomi origin when it is a host path, once it is known to
 * load; null while unknown-bad or failed.
 */
export function useIcon(icon?: string | null): string | null {
  const iconUrl = useHostAsset(icon);
  const [bad, setBad] = useState(() => !!iconUrl && failed.has(iconUrl));
  useEffect(() => {
    if (!iconUrl || failed.has(iconUrl)) {
      setBad(!!iconUrl);
      return;
    }
    setBad(false);
    const img = new Image();
    // A mask image loads in CORS mode; probe the same way, so an origin that
    // does not allow it shows the fallback rather than an empty mask.
    img.crossOrigin = "anonymous";
    img.onerror = () => {
      failed.add(iconUrl);
      setBad(true);
    };
    img.src = iconUrl;
  }, [iconUrl]);
  return iconUrl && !bad ? iconUrl : null;
}

/**
 * A package's icon: the SVG its bundle ships (`icon_url`), drawn as a CSS mask
 * in `currentColor`, else the generic package glyph. The one way the UI draws
 * a package (a token's `TokenIcon` draws the same way); the release check
 * holds the SVG to a square shape in `currentColor`, so only its silhouette matters here. It has no colour of its
 * own: the surface around it decides, as the curated marks did (accent in the
 * Library tile and a sent tag, muted in the picker, grey in trace chips).
 */
export function PackageMark({
  iconUrl,
  className,
}: {
  iconUrl?: string | null;
  className?: string;
}) {
  const url = useIcon(iconUrl);
  if (!url) {
    return (
      <PackageIcon aria-hidden="true" className={cn("shrink-0", className)} />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-package-icon={url}
      className={cn("inline-block shrink-0 bg-current", className)}
      style={maskStyle(url)}
    />
  );
}

/**
 * A package's mark in a Library row (32px) or detail header (48px): its own
 * icon without a tile, else the package glyph.
 */
export function PackageTile({
  iconUrl,
  size = "row",
}: {
  iconUrl?: string | null;
  size?: "row" | "detail";
}) {
  const detail = size === "detail";
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center",
        // The detail header's mark is blue; a row's stays ink.
        detail ? "text-aomi-fg size-12" : "text-aomi-fg size-8",
      )}
    >
      <PackageMark
        iconUrl={iconUrl}
        className={detail ? "size-10" : "size-6"}
      />
    </span>
  );
}
