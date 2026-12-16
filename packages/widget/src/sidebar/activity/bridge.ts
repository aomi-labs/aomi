import { isFailedResult } from "@aomi-labs/client/trace";
import { asRecord, asString } from "@aomi-labs/client/trace";

function network(value: unknown) {
  if (value === 1_151_111_081_099_710) return "solana:mainnet" as const;
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;
}

function amount(raw: unknown, token: Record<string, unknown> | null) {
  const decimals = token?.decimals;
  const symbol = asString(token?.symbol);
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
  return whole + (fraction ? "." + fraction : "") + " " + symbol;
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
  const hash = proof?.tx_hash ?? receipt?.tx_hash;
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
    hash: delivered ? asString(hash) : undefined,
    source: network(result.source_chain_id),
    sourceHash: asString(result.source_tx_hash),
    commitId: asString(result.commit_id),
    sourceId: asString(result.source_tx_id),
  } as const;
}
