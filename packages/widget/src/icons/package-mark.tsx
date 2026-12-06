import { useEffect, useState } from "react";
import { PackageIcon } from "@/icons/ui-icons";

import { cn } from "@/lib/cn";

const failed = new Set<string>();

/** The icon url once it is known to load; null while unknown-bad or failed. */
function useIcon(iconUrl?: string | null): string | null {
  const [bad, setBad] = useState(() => !!iconUrl && failed.has(iconUrl));
  useEffect(() => {
    if (!iconUrl || failed.has(iconUrl)) {
      setBad(!!iconUrl);
      return;
    }
    setBad(false);
    const img = new Image();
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
 * a package; the release check holds the SVG to a square shape in
 * `currentColor`, so only its silhouette matters here. It has no colour of its
 * own: the surface around it decides, as the curated marks did (accent in the
 * Library tile and a sent tag, muted in the picker, grey in trace chips).
 */
export function PackageMark({
  iconUrl,
  className,
  weight,
}: {
  iconUrl?: string | null;
  className?: string;
  /** Stroke of the fallback glyph; a shipped SVG keeps its own. */
  weight?: "thin" | "light" | "regular";
}) {
  const url = useIcon(iconUrl);
  if (!url) {
    return (
      <PackageIcon
        aria-hidden="true"
        weight={weight}
        className={cn("shrink-0", className)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-package-icon={url}
      className={cn("inline-block shrink-0 bg-current", className)}
      style={{
        maskImage: `url(${JSON.stringify(url)})`,
        maskSize: "contain",
        maskRepeat: "no-repeat",
        maskPosition: "center",
      }}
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
  const url = useIcon(iconUrl);
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center",
        // The detail header's mark is blue; a row's stays ink.
        detail ? "text-aomi-accent-strong size-12" : "text-aomi-fg size-8",
      )}
    >
      <PackageMark
        iconUrl={url}
        className={detail ? "size-10" : "size-6"}
        weight={detail ? "light" : undefined}
      />
    </span>
  );
}
