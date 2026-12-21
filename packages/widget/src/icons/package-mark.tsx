import { type CSSProperties, useEffect, useState } from "react";
import { PackageIcon } from "@/icons/ui-icons";

import { cn } from "@/lib/cn";
import { useHostAsset } from "@/lib/widget-storage";

/** The icon route of a `token:` or `package:` key; none for `token:generic`
 * or any other key. */
export function markUrl(key?: string): string | undefined {
  const split = key?.indexOf(":") ?? -1;
  if (!key || split < 0) return undefined;
  const id = encodeURIComponent(key.slice(split + 1));
  const kind = key.slice(0, split);
  if (kind === "token" && id !== "generic") return `/api/tokens/${id}/icon`;
  if (kind === "package") return `/api/packages/${id}/icon`;
  return undefined;
}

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
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  useEffect(() => {
    setFailedUrl(null);
    if (!iconUrl) return;
    const img = new Image();
    // A CSS mask uses CORS. Retry on remount or a changed URL, and ignore
    // late failures from a previously selected release.
    img.crossOrigin = "anonymous";
    img.onerror = () => setFailedUrl(iconUrl);
    img.src = iconUrl;
    return () => {
      img.onerror = null;
    };
  }, [iconUrl]);
  return iconUrl && failedUrl !== iconUrl ? iconUrl : null;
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
        detail ? "text-aomi-fg size-12" : "size-8",
      )}
    >
      <PackageMark
        iconUrl={iconUrl}
        className={detail ? "size-10" : "size-6"}
      />
    </span>
  );
}
