import { describe, it, expect } from "vitest";
import { bridgeStatus } from "./bridge";

const completed = {
  source_chain_id: 8453,
  destination_chain_id: 42161,
  state: "completed",
  destination_available: true,
  destination_token: { symbol: "USDC", decimals: 6 },
  observed_receipt: { amount_raw: "9000000", tx_hash: "observed" },
  destination_receipt_proof: { amount_raw: "1500000", tx_hash: "proven" },
};

describe("recorded bridge delivery", () => {
  it("uses the receipt proof before the provider's report", () => {
    const status = bridgeStatus(completed);
    expect(status?.amount?.value).toBe("1.5 USDC");
    expect(status?.hash).toBe("proven");
    const observed = bridgeStatus({
      ...completed,
      destination_receipt_proof: undefined,
    });
    expect(observed?.hash).toBe("observed");
    expect(observed?.amount?.value).toBe("9 USDC");
  });
  it.each(["pending", "unknown", "failed", "refunded", "partial"])(
    "keeps %s distinct without claiming delivery",
    (state) => {
      expect(bridgeStatus({ ...completed, state })).toMatchObject({
        state,
        amount: null,
        hash: undefined,
      });
    },
  );
  it("does not promote a missing balance check or a failed tool call", () => {
    expect(
      bridgeStatus({ ...completed, destination_available: undefined }),
    ).toMatchObject({ state: "unknown", amount: null, hash: undefined });
    expect(bridgeStatus({ ...completed, is_error: true })).toBeUndefined();
  });
  it("keeps Solana separate from EVM and rejects malformed units", () => {
    expect(
      bridgeStatus({
        ...completed,
        destination_chain_id: 1_151_111_081_099_710,
        destination_receipt_proof: { amount_raw: "1e6" },
      }),
    ).toMatchObject({ destination: "solana:mainnet", amount: null });
  });
});
