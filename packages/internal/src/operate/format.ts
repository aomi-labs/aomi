// Operate wire helpers shared by the Build UI, its BFF and the edge Worker.

/** Partner pricing is quoted in credits; 100 credits settle $1.00. */
export const creditsToUsd = (credits: unknown) => Number(credits ?? 0) / 100;

/** "eip155:8453" → 8453. Anything unparseable → 0. */
export function caipChainId(chain: unknown): number {
  const id = Number(String(chain ?? "").split(":")[1]);
  return Number.isSafeInteger(id) ? id : 0;
}
