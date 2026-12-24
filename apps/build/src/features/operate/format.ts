import { tokenChainLabel } from "@aomi-labs/widget/controls";

/** A log row's clock, to the second. */
export function clockLabel(value: unknown) {
  const n = Number(value ?? 0);
  return n > 0
    ? new Date(n * 1000).toLocaleTimeString([], { hour12: false })
    : "";
}

export function valueLabel(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw || raw === "0") return "–";
  return raw;
}

/** The backend's own chain name wins. */
export function chainLabel(row: {
  chainName?: string | null;
  chainId?: number;
  family?: string | null;
}) {
  if (row.chainName) return row.chainName;
  if (row.family === "svm") return "Solana";
  return row.chainId ? tokenChainLabel(`eip155:${row.chainId}`) : "–";
}
