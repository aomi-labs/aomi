import { type CSSProperties, useCallback, useEffect, useState } from "react";
import { IdentityMark } from "@/icons/identity-mark";
import { FlowArrowIcon, PackageIcon } from "@/icons/ui-icons";

import { cn } from "@/lib/cn";
import { hostAsset, useHostAsset, useHostOrigin } from "@/lib/widget-storage";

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

/** A faint disc that holds a mark's place until its file has arrived. */
const PLACEHOLDER = maskStyle(
  `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill-opacity=".16"/></svg>')}`,
);

/** Marks that can be drawn at once: loaded before, by any row. */
const loaded = new Set<string>();
/** Downloads in flight, so a preload and a row share one. */
const requests = new Map<string, Promise<void>>();
/** A mark that takes longer than this no longer holds anything up (ms). */
const PATIENCE = 1200;

function loadMark(url: string, priority: "auto" | "low" = "auto") {
  let request = requests.get(url);
  if (!request) {
    request = new Promise<void>((resolve, reject) => {
      const img = new Image();
      // A CSS mask uses CORS.
      img.crossOrigin = "anonymous";
      img.fetchPriority = priority;
      img.onload = () => {
        loaded.add(url);
        requests.delete(url);
        resolve();
      };
      // The next row to need it tries again.
      img.onerror = () => {
        requests.delete(url);
        reject(new Error(`No mark at ${url}`));
      };
      img.src = url;
    });
    requests.set(url, request);
  }
  return request;
}

/**
 * Downloads marks a picker is about to show, behind everything else the page
 * loads. The browser's own cache keeps them; nothing is stored here.
 */
export function usePreloadMarks() {
  const origin = useHostOrigin();
  return useCallback(
    (icons: Iterable<string | null | undefined>) => {
      for (const icon of icons) {
        const url = hostAsset(origin, icon);
        if (url && !url.startsWith("data:") && !loaded.has(url))
          void loadMark(url, "low").catch(() => {});
      }
    },
    [origin],
  );
}

/**
 * The icon url, on the Aomi origin when it is a host path; null once it is
 * known to fail. `style` draws it, or its placeholder until it has arrived.
 * `loading` until it can be drawn: what brings the mark in waits for it
 * (`data-mark-loading`), so a name never stands there without it.
 */
export function useIcon(icon?: string | null) {
  const iconUrl = useHostAsset(icon);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [readyUrl, setReadyUrl] = useState<string | null>(null);
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    setFailedUrl(null);
    if (!iconUrl || loaded.has(iconUrl)) return;
    // Ignore late answers for a previously selected release.
    let live = true;
    const wait = setTimeout(() => setSettled(iconUrl), PATIENCE);
    loadMark(iconUrl).then(
      () => live && setReadyUrl(iconUrl),
      () => live && setFailedUrl(iconUrl),
    );
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [iconUrl]);
  const url = iconUrl && failedUrl !== iconUrl ? iconUrl : null;
  const ready =
    !!url && (readyUrl === url || loaded.has(url) || url.startsWith("data:"));
  return {
    url,
    style: url ? (ready ? maskStyle(url) : PLACEHOLDER) : null,
    loading: (!!url && !ready && settled !== url) || undefined,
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
  const { url, style, loading } = useIcon(workflows ? null : iconUrl);
  if (workflows)
    return (
      <FlowArrowIcon
        aria-hidden="true"
        className={cn("size-4 shrink-0", className)}
      />
    );
  if (!url || !style) {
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
      style={style}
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
