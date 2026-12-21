import { asRecord } from "./internal/record";

/** A package-backed account or action can live outside a chain. */
export type AomiServiceLocation = {
  package: string;
  name: string;
  network: string;
};

export function serviceLocation(
  value: unknown,
): AomiServiceLocation | undefined {
  const entry = asRecord(value);
  if (
    !entry ||
    typeof entry.package !== "string" ||
    !entry.package.trim() ||
    typeof entry.name !== "string" ||
    !entry.name.trim() ||
    typeof entry.network !== "string" ||
    !entry.network.trim()
  )
    return;
  return { package: entry.package, name: entry.name, network: entry.network };
}
