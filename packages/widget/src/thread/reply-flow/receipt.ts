import type { DisplayChip } from "@aomi-labs/client";
import type { TracePart } from "@aomi-labs/client/trace";
import { asRecord, parseRecord } from "../tool-ui/types";

type Amount = Extract<DisplayChip, { kind: "amount" }> & {
  symbol: string;
  whole: string;
};

function exact(
  chip: DisplayChip | undefined,
  direction: "out" | "in",
): chip is Amount {
  return (
    chip?.kind === "amount" &&
    chip.direction === direction &&
    chip.vouched &&
    !chip.basis &&
    !!chip.symbol &&
    !!chip.whole &&
    /^\d+(?:\.\d+)?$/.test(chip.whole) &&
    /[1-9]/.test(chip.whole)
  );
}

function asset(value: unknown) {
  if (typeof value !== "string") return;
  return /^(native|0x0{40}|0xe{40})$/i.test(value)
    ? "native"
    : value.toLowerCase();
}

/** Only enrich an answer citing the confirmed transaction. A quote, an
 * approval or two unrelated transfers are never evidence of a swap. */
export function confirmedSwap(parts: readonly TracePart[], text: string) {
  if (/(?:~{3,}|\x60{3,})\s*mermaid\b/i.test(text)) return;
  const matches = [];
  for (const part of parts) {
    if (
      part.type !== "tool-call" ||
      part.running ||
      part.toolName !== "evm_commit_txs"
    )
      continue;
    const move = part.display?.result;
    if (
      move?.kind !== "moved" ||
      !exact(move.chip, "out") ||
      !exact(move.received, "in")
    )
      continue;
    const { chip: sent, received } = move;
    const result = parseRecord(part.result);
    const url = result?.transaction_url;
    if (
      result?.status !== "success" ||
      result.error ||
      typeof url !== "string" ||
      !url.startsWith("https://") ||
      !text.includes("](" + url + ")") ||
      !Array.isArray(result.pending_ids) ||
      sent.chain !== received.chain ||
      sent.chain !== "eip155:" + result.chain_ref
    )
      continue;

    const ids = result.pending_ids.map((item) => asRecord(item)?.id);
    const prepared = parts.some((step) => {
      if (
        step.type !== "tool-call" ||
        step.toolName !== "swap_prepare" ||
        step.running
      )
        return false;
      const swap = parseRecord(step.result);
      return (
        swap &&
        "eip155:" + swap.chain_id === sent.chain &&
        Array.isArray(swap.pending_tx_ids) &&
        swap.pending_tx_ids.some((id) => ids.includes(id)) &&
        asset(asRecord(swap.from_token)?.address) ===
          asset(sent.address ?? "native") &&
        asset(asRecord(swap.to_token)?.address) ===
          asset(received.address ?? "native")
      );
    });
    if (prepared) matches.push({ sent, received, url });
  }
  return matches.length === 1 ? matches[0] : undefined;
}

export type SwapReceipt = NonNullable<ReturnType<typeof confirmedSwap>>;
