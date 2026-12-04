import type { AomiReleaseVersion } from "@aomi-labs/client";

/** Older Manager rows have only their internal number. */
export function packageVersion(
  release: AomiReleaseVersion,
  number: number,
): string {
  return release.version ?? `0.0.${number}`;
}

export function buildDescription({
  built_with: built,
  engine,
}: AomiReleaseVersion): string {
  if (!built) return "published before versioning";
  const sdk = built.sdk
    ? `SDK ${built.sdk}`
    : built.interfaces.length
      ? "SDK unknown"
      : "text-only";
  return [
    `built with build-core ${built.build_core}`,
    sdk,
    engine && `needs engine ${engine}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
