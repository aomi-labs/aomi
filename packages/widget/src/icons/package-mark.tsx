import { type CSSProperties, useEffect, useState } from "react";
import { IdentityMark } from "@/icons/identity-mark";
import { FlowArrowIcon, PackageIcon } from "@/icons/ui-icons";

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

/** Marks that can be drawn at once: loaded before, by any row. */
const loaded = new Set<string>();
/** A mark that takes longer than this no longer holds anything up (ms). */
const PATIENCE = 1200;

/**
 * The icon url, on the Aomi origin when it is a host path; null once it is
 * known to fail. `loading` until it can be drawn: what brings the mark in
 * waits for it (`data-mark-loading`), so a name never stands there without it.
 */
export function useIcon(icon?: string | null) {
  const iconUrl = useHostAsset(icon);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    setFailedUrl(null);
    if (!iconUrl || loaded.has(iconUrl)) return;
    const wait = setTimeout(() => setSettled(iconUrl), PATIENCE);
    const img = new Image();
    // A CSS mask uses CORS. Retry on remount or a changed URL, and ignore
    // late failures from a previously selected release.
    img.crossOrigin = "anonymous";
    img.onerror = () => setFailedUrl(iconUrl);
    img.onload = () => {
      loaded.add(iconUrl);
      setSettled(iconUrl);
    };
    img.src = iconUrl;
    return () => {
      clearTimeout(wait);
      img.onerror = img.onload = null;
    };
  }, [iconUrl]);
  const url = iconUrl && failedUrl !== iconUrl ? iconUrl : null;
  return {
    url,
    loading: (!!url && settled !== url && !loaded.has(url)) || undefined,
  };
}

/**
 * A package's icon: the SVG its bundle ships (`icon_url`), drawn as a CSS mask
 * in `currentColor`, else the mark of its id, else the package glyph. The one way the UI draws
 * a package (a token's `TokenIcon` draws the same way); the release check
 * holds the SVG to a square shape in `currentColor`, so only its silhouette matters here. It has no colour of its
 * own: the surface around it decides, as the curated marks did (accent in the
 * Library tile and a sent tag, muted in the picker, grey in trace chips).
 */
export function PackageMark({
  id,
  iconUrl,
  className,
}: {
  /** Without an icon, a known package draws its own mark. */
  id?: string;
  iconUrl?: string | null;
  className?: string;
}) {
  // Workflows is the sidebar's own page, so it wears the sidebar's glyph.
  const workflows = id === "aomi/workflows";
  const { url, loading } = useIcon(workflows ? null : iconUrl);
  if (workflows)
    return (
      <FlowArrowIcon
        aria-hidden="true"
        className={cn("size-4 shrink-0", className)}
      />
    );
  if (!url) {
    return id ? (
      <IdentityMark id={id} kind="package" size={16} className={className} />
    ) : (
      <PackageIcon aria-hidden="true" className={cn("shrink-0", className)} />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-package-icon={url}
      data-mark-loading={loading}
      className={cn("inline-block size-4 shrink-0 bg-current", className)}
      style={maskStyle(url)}
    />
  );
}

/**
 * A package's mark in a Library row (32px) or detail header (48px): its own
 * icon without a tile, else the mark drawn from its id, so a list of packages
 * without icons is not a column of one box. No id: the package glyph.
 */
export function PackageTile({
  id,
  iconUrl,
  size = "row",
}: {
  id?: string;
  iconUrl?: string | null;
  size?: "row" | "detail";
}) {
  const detail = size === "detail";
  const { url } = useIcon(iconUrl);
  if (!url && id && id !== "aomi/workflows")
    return <IdentityMark id={id} kind="package" size={detail ? 48 : 32} />;
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center",
        detail ? "text-aomi-fg size-12" : "size-8",
      )}
    >
      <PackageMark
        id={id}
        iconUrl={iconUrl}
        className={detail ? "size-10" : "size-6"}
      />
    </span>
  );
}
