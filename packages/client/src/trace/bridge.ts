import { asRecord, stringValue } from "../internal/record";
import { isFailedResult } from "./items";

function network(value: unknown) {
  if (value === 1_151_111_081_099_710) return "solana:mainnet" as const;
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;
}

function amount(raw: unknown, token: Record<string, unknown> | undefined) {
  const decimals = token?.decimals;
  const symbol = stringValue(token?.symbol);
  if (
    typeof raw !== "string" ||
    !/^[0-9]{1,78}$/.test(raw) ||
    typeof decimals !== "number" ||
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > 255 ||
    !symbol ||
    !/^[A-Za-z0-9._+-]{1,32}$/.test(symbol)
  )
    return null;
  const padded = raw.padStart(decimals + 1, "0");
  const whole = padded.slice(0, padded.length - decimals);
  const fraction = padded.slice(padded.length - decimals).replace(/0+$/, "");
  const value = whole + (fraction ? "." + fraction : "") + " " + symbol;
  return {
    kind: "amount",
    source: "result",
    role: "primary",
    value,
    label: value,
  } as const;
}

/** Read the package's recorded delivery evidence. Confirmation on the source
 * chain alone never establishes that destination funds are available. */
export function bridgeStatus(result: Record<string, unknown> | null) {
  if (!result || isFailedResult(result)) return;
  const { state } = result;
  const delivered =
    state === "completed" && result.destination_available === true;
  const proof = asRecord(result.destination_receipt_proof);
  const receipt = asRecord(result.observed_receipt);
  const token = asRecord(result.destination_token) ?? asRecord(receipt?.token);
  // Older recorded checks kept the destination hash only in the provider reply.
  const hash =
    proof?.tx_hash ??
    receipt?.tx_hash ??
    asRecord(asRecord(result.provider_status)?.receiving)?.txHash;
  return {
    state: delivered
      ? "completed"
      : state === "pending" ||
          state === "partial" ||
          state === "refunded" ||
          state === "failed"
        ? state
        : "unknown",
    amount: delivered
      ? amount(proof?.amount_raw ?? receipt?.amount_raw, token)
      : null,
    destination: network(result.destination_chain_id),
    hash: delivered ? stringValue(hash) : undefined,
    source: network(result.source_chain_id),
    sourceHash: stringValue(result.source_tx_hash),
    commitId: stringValue(result.commit_id),
    sourceId: stringValue(result.source_tx_id),
  } as const;
}
