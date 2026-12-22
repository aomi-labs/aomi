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

/** A selected agent config can still be blocked by a missing package. */
export function releaseState(kind: "package" | "agent", number: number, current: number | null) {
  if (number === current) return kind === "agent" ? "Selected" : "Live";
  return current !== null && number < current ? "Previous" : "Uploaded";
}

export function promotionBody(input: import("./manager/releases").PromoteReleaseInput) {
  return {
    ...("version" in input
      ? { version: input.version, ...(input.keepLive && { keep_live: true }) }
      : { [input.kind === "package" ? "release" : "config"]: input.number }),
    expected_live: input.expectedLive,
  };
}
