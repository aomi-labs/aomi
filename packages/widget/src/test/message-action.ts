import type {
  MessageActionReview,
  MessageCommitReview,
} from "@aomi-labs/client";

/** An off-chain action whose EIP-712 domain uses an unrelated chain. */
export function actionReview(
  changes: Partial<MessageActionReview> = {},
): MessageCommitReview {
  const action: MessageActionReview = {
    kind: "action",
    title: "Open ETH long",
    action: "order",
    location: { package: "demo/service", name: "Example", network: "testnet" },
    owner: "0x2222222222222222222222222222222222222222",
    signer: "delegate",
    terms: "Up to $1,504.28 per ETH · Immediate or cancel",
    account: "007",
    effects: [
      {
        kind: "position",
        asset: "eth",
        symbol: "ETH",
        label: "Long 20×",
        amount: "+3.3238",
        estimated: false,
      },
      {
        kind: "margin",
        asset: "usdc",
        symbol: "USDC",
        label: "Margin used",
        amount: "248.75",
        estimated: true,
      },
    ],
    ...changes,
  };
  return {
    type: "sign",
    requestId: "evm-message:service",
    chainFamily: "evm",
    executionKind: "evm_message",
    signer:
      action.signer === "owner"
        ? action.owner
        : "0x1111111111111111111111111111111111111111",
    chainId: 1,
    description: "Sign message",
    payloads: [
      {
        kind: "evm_typed_data",
        typed_data: { domain: { chainId: 1337 }, message: { nonce: 7 } },
      },
    ],
    messageReview: { kind: "generic", rows: [action] },
    transactionSafety: {
      assessment: {
        version: 1,
        candidateDigest: "candidate",
        assessmentDigest: "assessment",
        registryVersion: "1",
        state: "complete",
        coverage: "supported",
        supportedOperationCount: 1,
        totalOperationCount: 1,
        checks: [
          {
            guardId: "managed_action",
            state: "complete",
            ruleVersion: "1",
            operationIds: ["0"],
            evidenceIds: ["a"],
          },
        ],
        findings: [],
        limitations: [],
      },
      decision: {
        mode: "strict",
        policyRevision: 1,
        assessmentDigest: "assessment",
        eligibility: "eligible",
        reasonCode: "eligible",
        bypassedFindingIds: [],
        bypassedRequirements: [],
      },
      authority: { eligibility: "eligible", reasonCode: "authority_valid" },
      simulationStatus: "unavailable",
    },
  };
}
