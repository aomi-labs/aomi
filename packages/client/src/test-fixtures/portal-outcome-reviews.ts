import type { ActionRequest } from "../agent/types";
import type { CommitView } from "../commits";

// Serialized by ReviewSnapshot::new and PortalOutcome::bind in product-mono
// 1d480ef7b. The unpriced request is identical except for the omitted fee.
export const portalOutcomeReviews = [
  {
    legacyDigest:
      "0xb9977285a8a6c30ee5823fdff3cc391215546aa5f150574c431b437d63bdaaec",
    priced: {
      version: 1,
      revision: 1,
      digest:
        "0x8bc12277c1d9100a4d592e956a41651fc8bc5e24976939b9c8eaf2b46e6389c7",
      request: {
        type: "execute_evm",
        transactions: [
          {
            chain_id: 1,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x2222222222222222222222222222222222222222",
            data: "0x",
            label: "Transfer",
            kind: "transfer",
          },
        ],
        simulation: {
          status: "passed",
          balanceChanges: [],
          approvals: [],
          fees: [],
          gas: {
            units: "55000",
          },
          warnings: [],
          logs: [],
          guards: [
            {
              name: "coverage",
              status: "passed",
            },
          ],
        },
        outcomeFee: {
          asset: "USDC",
          amountMicrousd: "7",
          unit: "gas",
          quantity: "55000",
          ratePerMillionMicrousd: "123",
          chargedOn: "confirmation",
        },
      },
      legs: [],
    },
  },
  {
    legacyDigest:
      "0x6aadb6d78e44658910718c5376bdb342bb40813450f6500982a130b3974171ed",
    priced: {
      version: 1,
      revision: 1,
      digest:
        "0x532b5fa5e2684c98bf1a7c69495fec942d6a748a0317aa4d5753aa9d09a105d9",
      request: {
        type: "execute_svm",
        transactions: [
          {
            payer: "11111111111111111111111111111111",
            cluster: "devnet",
            version: "legacy",
            instructions: [],
            description: "Transfer",
            kind: "transfer",
          },
        ],
        simulation: {
          status: "passed",
          balanceChanges: [],
          approvals: [],
          fees: [],
          gas: {
            units: "200001",
          },
          warnings: [],
          logs: [],
          guards: [
            {
              name: "coverage",
              status: "passed",
            },
          ],
        },
        outcomeFee: {
          asset: "USDC",
          amountMicrousd: "21",
          unit: "cu",
          quantity: "200001",
          ratePerMillionMicrousd: "100",
          chargedOn: "confirmation",
        },
      },
      legs: [],
    },
  },
] satisfies Array<{
  legacyDigest: string;
  priced: NonNullable<CommitView["review"]> & { request: ActionRequest };
}>;
