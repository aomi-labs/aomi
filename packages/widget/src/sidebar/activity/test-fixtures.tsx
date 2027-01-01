import { vi } from "vitest";
import type {
  SessionAction as Action,
  CommitController,
  CommitView,
  Event,
} from "@aomi-labs/client";

const runtime = vi.hoisted(() => ({
  pendingActions: [] as Action[],
  actionAttempts: new Map(),
  events: [] as Event[],
  commits: [] as CommitView[],
  commitController: undefined as CommitController | undefined,
  isRunning: false,
  turnState: undefined as string | undefined,
  executeAction: vi.fn(),
  rejectAction: vi.fn(),
  showNotification: vi.fn(),
  sendMessage: vi.fn(),
  currentThreadId: "thread-1",
  getThreadMetadata: vi.fn(
    (_id: string): { awaitingApproval?: string[] } | undefined => undefined,
  ),
}));

vi.mock("@aomi-labs/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/react")>()),
  useAomiRuntime: () => runtime,
  useOptionalAomiRuntime: () => runtime,
}));

vi.mock("@/thread/markdown-text", async () => {
  const { useMessagePartText } = await vi.importActual<
    typeof import("@assistant-ui/react")
  >("@assistant-ui/react");
  return {
    MarkdownText: () => {
      const { text } = useMessagePartText();
      const parts = text.split("**");
      return (
        <span className="aui-md">
          {parts.map((part, index) =>
            index % 2 ? <strong key={index}>{part}</strong> : part,
          )}
        </span>
      );
    },
  };
});

/** The wallet kit the sidebar reads; tests change it to move the active wallet. */
const walletKit = vi.hoisted(() => ({
  isReady: true,
  identity: {
    address: "0x1111111111111111111111111111111111111111",
    svmAddress: "payer-address",
  } as {
    address?: string;
    svmAddress?: string;
  },
  wallets: [] as unknown[],
  activateWallet: vi.fn(),
  supportedChains: [
    { id: 1, name: "Ethereum", nativeCurrency: { symbol: "ETH" } },
    { id: 8453, name: "Base", nativeCurrency: { symbol: "ETH" } },
  ],
}));

vi.mock("@/wallet/context", () => ({ useAomiWalletKit: () => walletKit }));

export function action(request: Action["request"]): Action {
  return {
    type: "action",
    event_id: "event-1",
    sequence: 1,
    turn_id: "turn-1",
    occurred_at: 1,
    id: "action-1",
    revision: 1,
    state: "pending",
    request,
    result: null,
    created_at: 1,
    expires_at: null,
  };
}

export function simulation(): Extract<
  Action["request"],
  { type: "execute_evm" }
>["simulation"] {
  return {
    status: "passed",
    balanceChanges: [],
    approvals: [],
    fees: [],
    gas: null,
    guards: [],
    logs: [],
    warnings: [],
  };
}

type Safety = NonNullable<
  Extract<Action["request"], { type: "execute_evm" }>["transactionSafety"]
>;

/** A guard assessment as the host sends it; `says` per operation, in order. */
export function transactionSafety(
  says: readonly (readonly string[])[],
  assessment: Partial<Safety["assessment"]> = {},
): Safety {
  return {
    assessment: {
      version: 1,
      candidateDigest: "candidate",
      assessmentDigest: "assessment",
      registryVersion: "1",
      state: "complete",
      coverage: "supported",
      supportedOperationCount: says.length,
      totalOperationCount: says.length,
      checks: says.flatMap((lines, operation) =>
        lines.map((line, index) => ({
          guardId: `guard-${operation}-${index}`,
          operationIds: [String(operation)],
          state: "complete" as const,
          evidenceIds: [],
          ruleVersion: "1",
          says: line,
        })),
      ),
      findings: [],
      limitations: [],
      ...assessment,
    },
    decision: {
      assessmentDigest: "assessment",
      eligibility: "eligible",
      reasonCode: "checks_passed",
    },
    authority: { eligibility: "eligible", reasonCode: "authority_valid" },
    simulationStatus: "passed",
  };
}

export { runtime, walletKit };
