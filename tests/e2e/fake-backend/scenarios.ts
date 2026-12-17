// Deterministic agent turns. A spec picks a turn by putting a marker in the
// message it sends, so the same spec text works against the route mock and
// the standalone server without any per-test configuration.
import type { EventBody } from "./protocol";

export const markers = {
  wallets: "[wallets]",
  tool: "[tool]",
  tx: "[tx]",
  pay: "[pay]",
  slow: "[slow]",
  notify: "[notify]",
} as const;

export type ScenarioName = keyof typeof markers | "reply";

export function scenarioFor(message: string): ScenarioName {
  for (const [name, marker] of Object.entries(markers))
    if (message.includes(marker)) return name as ScenarioName;
  return "reply";
}

export const replyText = (message: string) => `Fake reply: ${message}`;
export const editedReplyText = (message: string) =>
  `Fake edited reply: ${message}`;
export const rerunReplyText = (message: string) =>
  `Fake rerun reply: ${message}`;
export const fakeTxFrom = "0x00000000000000000000000000000000000a0a0a";

/** How the host shows the `[tool]` turn's balance read once it answered. */
export const balanceDisplay = {
  icon: "glyph:coins" as const,
  title: {
    running: "Checking ETH balance",
    done: "Checked ETH balance",
    source: "host" as const,
  },
  phrase: { verb: "Checked", noun: "ETH balance" },
  tier: 3,
  chips: [
    {
      kind: "chain" as const,
      chain: "eip155:8453",
      label: "Base",
      icon: "chain:eip155:8453",
    },
    {
      kind: "amount" as const,
      chain: "eip155:8453",
      amount: "1.5",
      label: "1.5 ETH",
      icon: "token:eth",
      vouched: true,
      symbol: "ETH",
      whole: "1.5",
    },
  ],
};

/** The same read while it runs: no answer yet, so no amount. */
export const balanceRunningDisplay = {
  ...balanceDisplay,
  chips: balanceDisplay.chips.slice(0, 1),
};

/** How the host shows the `[tx]` turn's staged transfer. */
export const sendDisplay = {
  icon: "glyph:send" as const,
  title: {
    running: "Preparing transaction",
    done: "Send 1 wei",
    source: "host" as const,
  },
  phrase: { verb: "Prepared", noun: "transfer" },
  tier: 1,
  chips: [
    {
      kind: "chain" as const,
      chain: "eip155:84532",
      label: "Base Sepolia",
      icon: "chain:eip155:84532",
    },
    {
      kind: "status" as const,
      status: "staged" as const,
      label: "Staged",
      icon: "glyph:success",
    },
  ],
  refs: ["call:1"],
};

/** Events after the user message for one turn. `undefined` terminal = held open. */
export function turnBody(
  scenario: ScenarioName,
  message: string,
  turn: number,
  answer = replyText(message),
  transactionFrom = fakeTxFrom,
  transactionText = "Review the simulated transfer before signing.",
): { events: EventBody[]; terminal: "complete" | "awaiting_action" | null } {
  const processing: EventBody = {
    type: "turn_state_changed",
    state: "processing",
  };
  switch (scenario) {
    case "wallets":
      return {
        events: [
          processing,
          {
            type: "tool_update",
            id: "portfolio",
            call_id: "portfolio",
            tool_name: "portfolio_read",
            result: { elapsed_seconds: 0 },
            display: {
              ...balanceRunningDisplay,
              title: {
                running: "Checking holdings",
                done: "Checked holdings",
                source: "host",
              },
            },
          },
        ],
        terminal: null,
      };
    case "tool":
      return {
        events: [
          processing,
          {
            type: "tool_update",
            id: `tool-${turn}`,
            call_id: `call-${turn}`,
            tool_name: "get_balance",
            result: { status: "working" },
            display: balanceRunningDisplay,
          },
          {
            type: "tool_complete",
            id: `tool-${turn}`,
            call_id: `call-${turn}`,
            tool_name: "get_balance",
            result: { balance: "1.5", symbol: "ETH" },
            display: balanceDisplay,
          },
          {
            type: "message",
            sender: "agent",
            content: answer,
            message_key: `answer-${turn}`,
          },
        ],
        terminal: "complete",
      };
    case "tx": {
      // The transfer the Action hands over, as the stage step queued it.
      const transfer = {
        chain_id: 84532,
        from: transactionFrom,
        to: "0x000000000000000000000000000000000000dEaD",
        value: "1",
        data: "0x",
      };
      return {
        events: [
          {
            type: "message",
            sender: "agent",
            content: "",
            tool_call_id: `stage-${turn}`,
            tool_name: "evm_stage_tx",
            tool_arguments: transfer,
            tool_result: [
              "evm_stage_tx",
              JSON.stringify({
                ...transfer,
                pending_tx_id: 1,
                current_lifecycle: "queued",
                label: "Send 1 wei",
                kind: "transfer",
              }),
            ],
            display: sendDisplay,
          },
          {
            type: "message",
            sender: "agent",
            content: transactionText,
            message_key: `answer-${turn}`,
          },
          {
            type: "action",
            id: `action-${turn}`,
            revision: 1,
            state: "pending",
            request: {
              type: "execute_evm",
              transactions: [
                {
                  ...transfer,
                  label: "Send 1 wei",
                  kind: "transfer",
                  broadcaster: "wallet",
                },
              ],
              simulation: {
                status: "passed",
                balanceChanges: [
                  {
                    account: transactionFrom,
                    asset: "native",
                    amount: "1",
                    direction: "out",
                    symbol: "ETH",
                    standard: "native",
                    chainId: 84532,
                  },
                ],
                approvals: [],
                fees: [],
                gas: {
                  units: "21000",
                  priceWei: "1000000000",
                  nativeCost: "21000000000000",
                },
                guards: [],
                logs: [],
                warnings: [],
              },
            },
            result: null,
            created_at: 1_700_000_000,
            expires_at: null,
          } as EventBody,
          { type: "turn_state_changed", state: "awaiting_action" },
        ],
        terminal: "awaiting_action",
      };
    }
    case "slow":
      return {
        events: [
          processing,
          {
            type: "tool_update",
            id: `tool-${turn}`,
            call_id: `call-${turn}`,
            tool_name: "get_balance",
            result: { status: "working" },
            display: balanceRunningDisplay,
          },
        ],
        terminal: null,
      };
    case "notify":
      return {
        events: [
          {
            type: "message",
            sender: "notice",
            content: "Fake notification: your transfer settled.",
            message_key: `notice-${turn}`,
          },
          {
            type: "message",
            sender: "agent",
            content: answer,
            message_key: `answer-${turn}`,
          },
        ],
        terminal: "complete",
      };
    case "pay":
    case "reply":
      return {
        events: [
          {
            type: "message",
            sender: "agent",
            content: answer,
            message_key: `answer-${turn}`,
          },
        ],
        terminal: "complete",
      };
  }
}

/** x402 v2 challenge the client's `wrapFetchWithPaymentChallenges` parses. */
export function paymentChallenge(resource: string) {
  return {
    x402Version: 2,
    error: "payment_required",
    resource: { url: resource, description: "Aomi chat turn" },
    accepts: [
      {
        scheme: "exact",
        network: "eip155:84532",
        amount: "10000",
        asset: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
        payTo: "0x000000000000000000000000000000000000dEaD",
        maxTimeoutSeconds: 60,
        extra: { name: "USDC", version: "2" },
      },
    ],
  };
}
