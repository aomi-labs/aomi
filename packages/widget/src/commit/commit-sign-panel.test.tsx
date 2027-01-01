import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import {
  AomiClient,
  AomiCommits,
  commitCapabilities,
  createScopedStorage,
  type CommitHandle,
  type CommitRefView,
  type AomiRulesDraft,
  type WorkflowRun,
} from "@aomi-labs/client";
import { CATALOG, entry, limit, rulesOf } from "@/account/rules/test-fixtures";
import { actionReview } from "@/test/message-action";
import { setDetailLevel } from "@/ui/aomi/detail-level";
import { reviewState, RunReview } from "@/scheduled/run-review";
import { CommitSignPanel } from "./commit-sign-panel";
import { confirmedMovements } from "./settlement";

const signer = "0x1111111111111111111111111111111111111111";
const ref = "cmt_panel";
const kit = vi.hoisted(() => ({
  identity: { address: undefined as string | undefined },
  wallets: [] as {
    key: string;
    family: string;
    address: string;
    brand?: string;
  }[],
  canConnect: true,
  connect: vi.fn(),
  activateWallet: vi.fn(),
  supportedChains: [
    { id: 1, name: "Ethereum", nativeCurrency: { symbol: "ETH" } },
  ],
}));
const signTransaction = vi.hoisted(() => vi.fn(async () => "0xsigned"));

vi.mock("@/wallet/context", () => ({ useAomiWalletKit: () => kit }));
vi.mock("@/wallet/use-action-capabilities", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/wallet/use-action-capabilities")>();
  return {
    ...actual,
    useCommitCapabilities: () =>
      commitCapabilities(
        {
          evm: { address: signer, chainId: () => 1, signTransaction },
        },
        actual.useCommitRecovery(),
      ),
  };
});

const view = (overrides: Partial<CommitRefView> = {}): CommitRefView => ({
  version: 2,
  commit_id: ref,
  thread_id: "cli-thread",
  stage_id: "direct:a:0",
  chain_family: "evm",
  chain_ref: "1",
  signer,
  broadcaster: "hosted",
  state: "needs_signature",
  transaction_id: null,
  failure_code: null,
  batch: null,
  wallet_attempt: null,
  review: {
    version: 2,
    revision: 1,
    digest: "digest-2",
    request: {
      type: "execute_evm",
      transactions: [
        {
          chain_id: 1,
          from: signer,
          to: "0x2222222222222222222222222222222222222222",
          data: "0x",
          label: "Transfer",
          kind: "transaction",
        },
      ],
      simulation: {
        status: "passed",
        balanceChanges: [],
        approvals: [],
        warnings: [],
        fees: [],
        guards: [],
        gas: null,
        logs: [],
      },
    },
    legs: [],
  },
  action: {
    kind: "sign",
    payload: {
      kind: "evm_transaction",
      chain_id: 1,
      signer,
      transaction: {
        to: "0x2222222222222222222222222222222222222222",
        data: "0x",
        value: "0",
        nonce: 0,
        gas: "21000",
        max_fee_per_gas: "1",
        max_priority_fee_per_gas: "1",
      },
    },
  } as unknown as CommitRefView["action"],
  origin: "cli",
  origin_agent_id: null,
  initiator: "cli",
  notify: "cli",
  sign_url: `https://portal.example/sign/${ref}`,
  created_at: Math.floor(Date.now() / 1000) - 5 * 60,
  can_approve: false,
  ...overrides,
});

/** An agent-wallet commit parked for approval: no action, nothing signed. */
const parked = (overrides: Partial<CommitRefView> = {}) =>
  view({
    state: "awaiting_approval",
    action: null,
    signing_mode: "auto",
    can_approve: true,
    approval: {
      state: "pending",
      client: "mcp",
      expires_at: Math.floor(Date.now() / 1000) + 600,
      approved_at: null,
      approved_by: null,
    },
    ...overrides,
  });

const approved = parked({
  state: "needs_signature",
  can_approve: false,
  approval: {
    ...parked().approval!,
    state: "approved",
    approved_by: "portal",
    approved_at: 1_760_529_700,
  },
});

const pendingAttempt = {
  attempt_id: "attempt-1",
  transport: "send_calls",
  state: "awaiting_wallet",
  transaction_id: null,
  failure_code: null,
} as const;

let handle: CommitHandle | undefined;
async function open(
  initial: CommitRefView,
  after?:
    | CommitRefView
    | ({ code: string; status: number } & Record<string, unknown>),
) {
  const writes: { path: string; body: unknown }[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (init?.method === "POST") {
      writes.push({ path, body: JSON.parse(String(init.body)) });
      if (after && "code" in after && !("commit_id" in after))
        return Response.json(after, { status: after.status });
      return Response.json(after ?? initial);
    }
    return Response.json(initial);
  });
  handle = await new AomiCommits(
    new AomiClient({ baseUrl: "https://api.example", guest: false, fetch }),
  ).get(ref);
  return { handle, writes };
}

// The panel loads its card on demand; the first test shouldn't time that.
beforeAll(async () => {
  await import("./approval");
});

/** The page's own read: the account's connections. */
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      return Response.json({
        connections: [
          {
            key: "telegram:77",
            kind: "telegram",
            name: "@HooditBot",
            removable: false,
          },
        ],
      });
    }),
  );
  kit.identity.address = signer;
  kit.wallets = [];
  kit.connect.mockReset();
  kit.activateWallet.mockReset();
  signTransaction.mockClear();
});
afterEach(() => {
  setDetailLevel("essential");
  vi.unstubAllGlobals();
  handle?.close();
  handle = undefined;
  cleanup();
});

describe("CommitSignPanel", () => {
  it("uses the same checked service, signer, owner and effects on the sign page", async () => {
    const owner = "0xabcdef0123456789abcdef0123456789abcdef01";
    kit.wallets = [
      { key: "w_3", family: "evm", address: owner, brand: "MetaMask" },
    ];
    const initial = parked();
    initial.review!.request = actionReview({ owner });
    const { handle } = await open(initial);
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(
      await screen.findByRole("button", { name: "Sign order" }),
    ).toBeEnabled();
    expect(screen.getByText("Open ETH long")).toBeVisible();
    expect(screen.getByTitle("Example Testnet")).toBeVisible();
    expect(screen.getAllByTestId("action-effect")).toHaveLength(2);
    const line = screen.getByLabelText(`Signing wallet ${owner}`).closest("p")!;
    expect(line).toHaveTextContent(/MetaMask0xabcd…ef01/i);
    expect(line.querySelector("[data-wallet-brand]")).toHaveAttribute(
      "data-wallet-brand",
      "metamask",
    );
    act(() => setDetailLevel("pro"));
    // The card may not listen to the level yet: it catches up once it does.
    fireEvent.click(
      await screen.findByRole("button", { name: "Order details" }),
    );
    expect(screen.getByText("Agent key").nextSibling).toHaveTextContent(signer);
    expect(line).not.toHaveTextContent("Aomi");
    expect(screen.queryByRole("button", { name: "Connect wallet" })).toBeNull();
    expect(screen.queryByTitle("Ethereum")).toBeNull();
  });

  it.each(["needs_signature", "confirmed"] as const)(
    "uses the staged Solana action title in an existing %s review",
    async (state) => {
      const instruction = {
        payer: "wallet",
        cluster: "mainnet-beta",
        accounts: [],
        program_id: "11111111111111111111111111111111",
        data_base64: "AgAAAAEAAAAAAAAA",
        description: "Transfer SOL",
        kind: "transfer",
      };
      const initial = view({
        chain_family: "svm",
        chain_ref: "mainnet-beta",
        signer: "wallet",
        state,
        action: null,
      });
      initial.review!.request = {
        type: "execute_svm",
        transactions: [
          {
            payer: "wallet",
            cluster: "mainnet-beta",
            version: "legacy",
            description: "svm bundle of 2 instructions",
            kind: "svm_assembled",
            instructions: [
              {
                ...instruction,
                program_id: "ComputeBudget111111111111111111111111111111",
                description: "compute_budget",
              },
              instruction,
            ],
          },
        ],
        simulation: {
          status: "passed",
          balanceChanges: [],
          approvals: [],
          warnings: [],
          fees: [],
          guards: [],
          gas: null,
          logs: [],
        },
      };
      const { handle } = await open(initial);
      render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
      expect(screen.getByText("Transfer SOL")).toBeInTheDocument();
      expect(screen.queryByText(/svm bundle|compute_budget/)).toBeNull();
    },
  );

  it.each(["evm:1", "evm-message:1"])(
    "keeps an unavailable %s request rejectable without a wallet",
    async (stage_id) => {
      const initial = view({ stage_id, review: null, action: null });
      const { handle, writes } = await open(initial, {
        ...initial,
        version: initial.version + 1,
        state: "rejected",
      });
      render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
      expect(
        screen.getByRole("heading", { name: "Review unavailable" }),
      ).toBeTruthy();
      expect(screen.getByText(/request can’t be signed/)).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: /Sign|Send|Approve/ }),
      ).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Reject request" }));
      await waitFor(() => expect(writes).toHaveLength(1));
      expect(writes[0]).toEqual({
        path: `/v1/commits/${ref}/reject`,
        body: { version: initial.version },
      });
      expect(signTransaction).not.toHaveBeenCalled();
    },
  );

  it("renders the review with its origin and signs the reviewed version", async () => {
    const { handle, writes } = await open(
      view(),
      view({
        version: 3,
        state: "submitted",
        action: null,
        transaction_id: null,
      }),
    );
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);

    expect(screen.getByText("From CLI · 5 min ago")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Wallet impact" })).toBeTruthy();
    expect(screen.queryByText(/Approve/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Sign/ }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({
      path: `/v1/commits/${ref}/sign`,
      body: { version: 2, review_digest: "digest-2", payloads: ["0xsigned"] },
    });
    // Sent: one screen saying so until Commit Service confirms, with the
    // panel's row (Signed lit) and no buttons left to press.
    expect(
      await screen.findByRole("heading", { name: "Transaction sent" }),
    ).toBeTruthy();
    expect(screen.getByRole("status")).toHaveTextContent("Confirming");
    expect(
      screen.getByLabelText(
        /Transaction preparation: committed; signing: signed/,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reject|Send/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /explorer/i })).toBeNull();
  });

  it("names a network for a message only when the message does", async () => {
    const message = (typed_data?: unknown) =>
      view({
        review: {
          ...view().review,
          request: {
            type: "sign",
            requestId: "message",
            chainFamily: "evm",
            executionKind: "evm_message",
            signer,
            chainId: 1,
            description: "Log in to Hoodit",
            payloads: [
              typed_data
                ? { kind: "evm_typed_data", typed_data }
                : { kind: "evm_personal", message: "hello" },
            ],
          },
        } as unknown as CommitRefView["review"],
      });
    const plain = await open(message());
    const { unmount } = render(
      <CommitSignPanel handle={plain.handle} onClose={vi.fn()} />,
    );
    expect(screen.getByTitle("Log in to Hoodit")).toBeTruthy();
    expect(screen.queryByTitle("Ethereum")).toBeNull();
    unmount();

    const typed = await open(message({ domain: { chainId: 1 }, message: {} }));
    render(<CommitSignPanel handle={typed.handle} onClose={vi.fn()} />);
    expect(screen.getByTitle("Ethereum")).toBeTruthy();
  });

  it("checks an interrupted bundle without another signature or submission", async () => {
    const { handle, writes } = await open(
      view({
        broadcaster: "wallet",
        wallet_attempt: pendingAttempt,
      }),
    );
    kit.identity.address = undefined;
    const refresh = vi.spyOn(handle, "refresh");
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Check status" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(writes).toEqual([]);
    expect(signTransaction).not.toHaveBeenCalled();
  });

  it("labels expired history as uncertain when the schedule says to check", async () => {
    const { handle } = await open(
      view({ state: "expired", failure_code: "commit_expired", action: null }),
    );
    render(
      <CommitSignPanel
        handle={handle}
        onClose={vi.fn()}
        embedded
        checkWallet
      />,
    );
    expect(screen.getByText("Check your wallet")).toBeVisible();
    expect(screen.queryByText("Expired")).toBeNull();
  });

  it("never says nothing was signed once the wallet was asked", async () => {
    const { handle } = await open(
      view({
        state: "expired",
        failure_code: "commit_expired",
        action: null,
        wallet_attempt: pendingAttempt,
      }),
    );
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(screen.getByText(/It may have sent this/)).toBeTruthy();
    expect(screen.queryByText(/Nothing was signed/)).toBeNull();
  });

  it("follows Commit Service, not the wallet's receipt, until it confirms", async () => {
    const hash = `0x${"cd".repeat(32)}`;
    const initial = view({
      broadcaster: "wallet",
      wallet_attempt: {
        attempt_id: "attempt-1",
        transport: "browser_send",
        state: "observing",
        transaction_id: hash,
        failure_code: null,
      },
    });
    const { handle } = await open(initial);
    // The browser wallet saw a receipt on its own network.
    for (const leg of new Set([handle, handle.next]))
      Object.defineProperty(leg, "onChain", { get: () => "success" });
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);

    expect(
      screen.getByRole("heading", { name: "Transaction sent" }),
    ).toBeTruthy();
    expect(screen.getByRole("status")).toHaveTextContent("Confirming");
    expect(screen.queryByText(/Confirmed on chain/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
    // The step bar agrees: signed, and not yet in History.
    expect(screen.getByLabelText(/signing: signed/)).toBeTruthy();
    expect(screen.queryByTestId("activity-history-row")).toBeNull();
    expect(screen.queryByRole("link", { name: /explorer/i })).toBeNull();

    initial.state = "confirmed";
    initial.transaction_id = hash;
    initial.version++;
    await act(() => handle.refresh().then(() => undefined));
    expect(screen.getByRole("heading", { name: "Confirmed" })).toBeTruthy();
    expect(
      screen.getByRole("link", {
        name: "Transfer, Confirmed. Open in the explorer",
      }),
    ).toHaveAttribute("href", `https://etherscan.io/tx/${hash}`);
  });

  it("links the earlier review a signature waits for", async () => {
    const { handle } = await open(view(), {
      code: "commit_older_review_first",
      status: 409,
      message: "An earlier review is still waiting. Sign or reject it first.",
      older_commit_ref: "cmt_older",
    });
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Sign/ }));
    expect(
      await screen.findByRole("link", { name: "Open the earlier review" }),
    ).toHaveAttribute("href", "/sign/cmt_older");
    expect(screen.getByRole("alert")).toHaveTextContent(
      /^An earlier review is still waiting\. Sign or reject it first\. Open/,
    );
  });

  it("says why a commit out of order was not sent", async () => {
    const { handle } = await open(
      view({
        state: "failed",
        action: null,
        failure_code: "commit_restage_needed",
      }),
    );
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Nothing was sent" }));
    expect(screen.getByText(/Ask again to prepare it fresh/)).toBeTruthy();
  });

  it("says a reverted transaction moved nothing but cost its fee", async () => {
    const { handle } = await open(
      view({
        state: "failed",
        action: null,
        failure_code: "commit_chain_reverted",
        transaction_id: `0x${"ef".repeat(32)}`,
        network_fee: { amount: "0.0000013", payer: "wallet" },
      }),
    );
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(
      screen.getByRole("heading", { name: "Transaction failed" }),
    ).toBeTruthy();
    expect(
      screen.getByText(/No tokens moved\. You only paid the network fee\./),
    ).toBeTruthy();
    expect(screen.getByText("Network fee")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /Open in the explorer/ }),
    ).toBeTruthy();
  });

  it("claims nothing about tokens or fees after an unexplained failure", async () => {
    const { handle } = await open(
      view({
        state: "failed",
        action: null,
        failure_code: "commit_unknown",
        transaction_id: `0x${"ef".repeat(32)}`,
      }),
    );
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(
      screen.getByRole("heading", { name: "Transaction failed" }),
    ).toBeTruthy();
    expect(screen.queryByText(/No tokens moved|network fee/i)).toBeNull();
  });

  it("says nothing was signed when a request nobody opened expires", async () => {
    const { handle } = await open(
      view({ state: "expired", failure_code: "commit_expired", action: null }),
    );
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Expired" })).toBeTruthy();
    expect(screen.getByText(/Nothing was signed/)).toBeTruthy();
  });

  it.each([
    [{ can_renew: true }, "/workflows/runs/run%2F1"],
    [{ can_renew: false }, undefined],
    [{ can_renew: true, check_wallet: true }, undefined],
  ] as const)(
    "links a workflow's expired request only when safe to renew: %j",
    async (request, href) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json({ run: { request } })),
      );
      const { handle } = await open(
        view({
          state: "expired",
          failure_code: "commit_expired",
          action: null,
          origin: "cron",
          thread_id: "run/1",
        }),
      );
      render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
      await waitFor(() => expect(fetch).toHaveBeenCalled());
      await act(async () => {});
      expect(
        screen
          .queryByRole("link", { name: "Get a new price" })
          ?.getAttribute("href"),
      ).toBe(href);
      vi.unstubAllGlobals();
    },
  );

  it("asks for exactly the commit's signer before signing", async () => {
    kit.identity.address = "0x9999999999999999999999999999999999999999";
    const { handle } = await open(view());
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);

    // The Submit slot connects the wallet first.
    expect(screen.queryByRole("button", { name: /Sign/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Connect wallet" }));
    await waitFor(() =>
      expect(kit.connect).toHaveBeenCalledWith({ family: "evm" }),
    );
  });

  it("switches to a linked signer instead of connecting a new wallet", async () => {
    kit.identity.address = undefined;
    kit.wallets = [
      { key: "evm:signer", family: "evm", address: signer, brand: "MetaMask" },
    ];
    const { handle } = await open(view());
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Switch to MetaMask" }));
    await waitFor(() =>
      expect(kit.activateWallet).toHaveBeenCalledWith("evm:signer"),
    );
    expect(kit.connect).not.toHaveBeenCalled();
  });

  it("links the transaction only once it is confirmed, as History does", async () => {
    const hash = `0x${"ab".repeat(32)}`;
    const initial = parked({ state: "submitted", transaction_id: hash });
    const { handle } = await open(initial);
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);

    expect(
      await screen.findByRole("button", { name: "Signing…" }),
    ).toBeDisabled();
    // No explorer link under the review.
    expect(screen.queryByRole("link", { name: /explorer/i })).toBeNull();

    initial.state = "confirmed";
    initial.version++;
    await act(() => handle.refresh().then(() => undefined));
    expect(screen.getByRole("heading", { name: "Confirmed" })).toBeTruthy();
    expect(
      screen.getByRole("link", {
        name: "Transfer, Confirmed. Open in the explorer",
      }),
    ).toHaveAttribute("href", `https://etherscan.io/tx/${hash}`);
  });
});

describe("CommitSignPanel · sequential batch", () => {
  const second = "cmt_second";
  const batch = (index: number) => ({
    batch_id: "batch_1",
    index,
    ordered_stage_ids: ["evm:1", "evm:2"],
    ordered_commit_ids: [ref, second],
    sources: [],
    predecessor_commit_id: index ? ref : null,
    review_digest: "batch-digest",
  });
  // Every member carries the batch's review: both legs' transactions.
  const review = view().review!;
  const request = review.request as Extract<
    typeof review.request,
    { type: "execute_evm" }
  >;
  const batchReview = {
    ...review,
    version: 3,
    request: {
      ...request,
      transactions: [
        { ...request.transactions[0]!, label: "Approve" },
        { ...request.transactions[0]!, label: "Swap" },
      ],
    },
  };
  const leg = (index: number, overrides: Partial<CommitRefView> = {}) =>
    view({
      commit_id: index ? second : ref,
      stage_id: `evm:${index + 1}`,
      batch: batch(index),
      review: batchReview,
      ...overrides,
    });
  const done = (index: number, state: CommitRefView["state"]) =>
    leg(index, {
      version: 3,
      state,
      action: null,
      transaction_id: `0xhash${index}`,
    });

  /** Each leg needs its own signature; the second asks once the first lands. */
  // The idle send button, not its in-flight "Signing…".
  const SEND = /^Sign( \d+)? transactions?$/;
  async function openBatch(
    secondOutcome: CommitRefView["state"],
    secondOnceSignable: Partial<CommitRefView> = {},
  ) {
    const views = new Map([
      [ref, leg(0)],
      [second, leg(1, { action: null })],
    ]);
    const writes: string[] = [];
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const id = new URL(String(input)).pathname.split("/")[3]!;
      if (init?.method === "POST") {
        writes.push(id);
        if (id === ref) {
          views.set(ref, done(0, "confirmed"));
          views.set(second, leg(1, secondOnceSignable));
        } else views.set(second, done(1, secondOutcome));
      }
      return Response.json(views.get(id));
    });
    handle = await new AomiCommits(
      new AomiClient({ baseUrl: "https://api.example", guest: false, fetch }),
    ).get(ref);
    return { handle, writes };
  }

  const receipt: WorkflowRun = {
    job_id: "job",
    thread_id: "workflow",
    parent_thread_id: "cli-thread",
    source: "chat",
    name: "Swap",
    permission: "ask",
    status: "needs_signature",
    started_at: 1,
    last_active_at: 2,
    inputs: {},
    steps: [],
    summary: null,
    transactions: [ref, second].map((id) => ({
      ref: id,
      chain: "1",
      family: "evm",
      state: "needs_signature",
      version: 2,
      signer,
      expires_at: 1_900_000_000,
      batch: "batch_1",
    })),
  };

  function openReview(
    views: CommitRefView[],
    onExpiry?: () => void,
    expires_at = 1,
    run = receipt,
  ) {
    const transactions = views.map(({ commit_id, state }) => ({
      ...receipt.transactions![0]!,
      ref: commit_id,
      batch: commit_id,
      state,
      expires_at,
    }));
    const reads = vi.fn();
    const writes = vi.fn();
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const initial = views.find((v) => String(input).includes(v.commit_id));
        if (init?.method === "POST") {
          writes(String(input), JSON.parse(String(init.body)));
          return Response.json({ ...initial, state: "rejected", action: null });
        }
        if (!initial) return Response.json({ connections: [] });
        reads();
        return Response.json(initial);
      },
    );
    render(
      <RunReview
        run={{ ...run, transactions }}
        close={vi.fn()}
        onExpiry={onExpiry}
      />,
    );
    return { reads, writes };
  }

  function recover(record: Partial<CommitHandle["recoveryRecord"]>) {
    const storage = createScopedStorage({ backendUrl: "" });
    const key = `aomi:commit-recovery:cli-thread:${ref}`;
    storage.setJson(key, { clientRequestId: "req", ...record });
    onTestFinished(() => storage.remove(key));
  }

  const records = [
    { attemptId: "attempt" },
    { transactionId: "hash" },
    { callsId: "bundle" },
    { attemptId: "attempt", transactionId: "hash" },
  ];

  it.each(records)(
    "only checks browser recovery on an expired run %j",
    async (record) => {
      recover(record);
      const onExpiry = vi.fn();
      const { reads, writes } = openReview(
        [view({ broadcaster: "wallet" })],
        onExpiry,
      );
      await waitFor(() =>
        expect(onExpiry).toHaveBeenLastCalledWith("check_wallet"),
      );
      expect(onExpiry).not.toHaveBeenCalledWith("expired");
      expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
      expect(screen.queryByRole("button", { name: SEND })).toBeNull();
      reads.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Check status" }));
      await waitFor(() => expect(reads).toHaveBeenCalled());
      expect(writes).not.toHaveBeenCalled();
      expect(signTransaction).not.toHaveBeenCalled();
    },
  );

  async function beforeExpiry(initial: CommitRefView, onExpiry?: () => void) {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await act(async () => {
      openReview([initial], onExpiry, Math.floor(Date.now() / 1000) + 1, {
        ...receipt,
        source: "schedule",
        thread_id: initial.thread_id,
        parent_thread_id: null,
      });
    });
  }

  const expire = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

  it.each(["unasked", "request ID only", "no callback"])(
    "removes approval at expiry (%s)",
    async (scenario) => {
      if (scenario === "request ID only") recover({});
      const onExpiry = scenario === "no callback" ? undefined : vi.fn();
      await beforeExpiry(parked(), onExpiry);
      expect(
        screen.getByRole("button", { name: /Approve transaction/ }),
      ).toBeEnabled();
      await expire();
      expect(screen.queryByRole("button", { name: /Approve|Send/ })).toBeNull();
      if (onExpiry) expect(onExpiry).toHaveBeenLastCalledWith("expired");
      else expect(screen.getByText("Request expired.")).toBeVisible();
    },
  );

  it.each(records)(
    "keeps browser recovery across expiry %j",
    async (record) => {
      recover(record);
      const onExpiry = vi.fn();
      await beforeExpiry(view({ broadcaster: "wallet" }), onExpiry);
      const check = screen.getByRole("button", { name: "Check status" });
      await expire();
      expect(check).toBeVisible();
      expect(onExpiry).toHaveBeenLastCalledWith("check_wallet");
      expect(signTransaction).not.toHaveBeenCalled();
    },
  );

  it("waits for the commit before declaring expiry", async () => {
    const onExpiry = vi.fn();
    const get = vi
      .spyOn(AomiCommits.prototype, "get")
      .mockReturnValueOnce(new Promise(() => {}));
    await beforeExpiry(view(), onExpiry);
    await expire();
    expect(get).toHaveBeenCalled();
    expect(onExpiry).not.toHaveBeenCalledWith("expired");
  });

  it.each([
    ["wallet attempt", view({ wallet_attempt: pendingAttempt })],
    ["approval", approved],
  ] as const)("keeps the review after %s across expiry", async (_, initial) => {
    const onExpiry = vi.fn();
    await beforeExpiry(initial, onExpiry);
    const panel = screen.getByRole("region", { name: "Transaction request" });
    await expire();
    expect(panel).toBeVisible();
    expect(onExpiry).not.toHaveBeenCalledWith("expired");
    if (initial.wallet_attempt)
      expect(onExpiry).toHaveBeenLastCalledWith("check_wallet");
    expect(signTransaction).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "keeps only Reject for a locally expired legacy run (parked %s)",
    async (auto) => {
      const { writes } = openReview([auto ? parked() : view()]);
      const reject = await screen.findByRole("button", { name: "Reject" });
      expect(
        screen.queryByRole("button", { name: /Approve|Send|Check status/ }),
      ).toBeNull();
      fireEvent.click(reject);
      await waitFor(() =>
        expect(writes).toHaveBeenCalledExactlyOnceWith(
          expect.stringContaining(`/v1/commits/${ref}/reject`),
          { version: 2 },
        ),
      );
      expect(signTransaction).not.toHaveBeenCalled();
    },
  );

  it("does not grant legacy rejection to a session without approval rights", async () => {
    openReview([parked({ can_approve: false })]);
    await screen.findByText("Request expired.");
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it.each([ref, second])(
    "keeps only status checks when %s was asked and both batches expired",
    async (asked) => {
      const views = [ref, second].map((id) => {
        const label =
          id === asked ? "Add 144 USDC margin" : "Add 120 USDC margin";
        const tx = { ...request.transactions[0]!, label };
        return view({
          commit_id: id,
          review: { ...review, request: { ...request, transactions: [tx] } },
          wallet_attempt: id === asked ? pendingAttempt : null,
        });
      });
      const onExpiry = vi.fn();
      openReview(views, onExpiry);
      expect(
        await screen.findByRole("button", { name: "Check status" }),
      ).toBeEnabled();
      expect(
        screen.getByRole("heading", { name: /Wallet status/ }),
      ).toBeVisible();
      expect(screen.getByText("Add 144 USDC margin")).toBeVisible();
      expect(await screen.findByText("Add 120 USDC margin")).toBeVisible();
      expect(await screen.findByText("Request expired.")).toBeVisible();
      expect(screen.queryByRole("button", { name: SEND })).toBeNull();
      expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
      expect(onExpiry).toHaveBeenLastCalledWith("check_wallet");
    },
  );

  it("queues a later member only while it needs a separate request", async () => {
    const { handle } = await openBatch("confirmed");
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(screen.getAllByText("Queued")).toHaveLength(1);
    expect(
      screen.getByLabelText(/not signed.*Waiting for previous transaction/),
    ).toBeTruthy();
    expect(signTransaction).not.toHaveBeenCalled();
  });

  it("keeps a sent bundle together when the wallet can no longer bundle", async () => {
    const views = new Map([
      [
        ref,
        leg(0, {
          action: null,
          wallet_attempt: {
            attempt_id: "prior",
            state: "observing",
            transport: "send_calls",
            transaction_id: null,
            failure_code: null,
          },
        }),
      ],
      [second, leg(1, { action: null })],
    ]);
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) =>
      Response.json(views.get(new URL(String(input)).pathname.split("/")[3]!)),
    );
    handle = await new AomiCommits(
      new AomiClient({ baseUrl: "https://api.example", guest: false, fetch }),
    ).get(ref);
    handle.canSign({ canWalletSendCalls: () => false });
    expect(handle.members[1]?.groupPlan).toMatchObject({
      transport: "send_calls",
      atomic: false,
    });
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(screen.queryByText("Queued")).toBeNull();
    expect(signTransaction).not.toHaveBeenCalled();
  });

  it("opens one matching workflow review and never signs on mount", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      const path = String(input);
      if (path.includes(ref)) return Response.json(leg(0));
      if (path.includes(second)) return Response.json(leg(1, { action: null }));
      return Response.json({ connections: [] });
    });
    vi.stubGlobal("fetch", fetch);
    const { rerender } = render(<RunReview run={receipt} close={vi.fn()} />);
    expect(await screen.findByRole("button", { name: SEND })).toBeTruthy();
    expect(
      screen.getAllByRole("region", { name: "Transaction request" }),
    ).toHaveLength(1);
    expect(signTransaction).not.toHaveBeenCalled();
    const region = screen.getByRole("region", { name: "Transaction request" });
    const ahead = {
      ...receipt,
      transactions: receipt.transactions!.map((tx) => ({ ...tx, version: 3 })),
    };
    rerender(<RunReview run={ahead} close={vi.fn()} />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(region.isConnected).toBe(true);
    expect(region.closest("[inert]")).toBeTruthy();
    rerender(<RunReview run={receipt} close={vi.fn()} />);
    expect(region.closest("[inert]")).toBeNull();
    rerender(<RunReview run={{ ...receipt, test: true }} close={vi.fn()} />);
    expect(screen.queryByRole("button", { name: SEND })).toBeNull();
    rerender(
      <RunReview run={{ ...receipt, permission: "read" }} close={vi.fn()} />,
    );
    expect(screen.queryByRole("button", { name: SEND })).toBeNull();
  });

  it("can approve a scheduled swap whose call carries its sealed quote", async () => {
    const [approve, swap] = batchReview.request.transactions;
    const member = (index: number) =>
      parked({
        commit_id: index ? second : ref,
        batch: batch(index),
        review: {
          ...batchReview,
          request: {
            ...batchReview.request,
            transactions: [
              approve,
              { ...swap, guard_evidence: { httpRecord: { status: 200 } } },
            ],
          },
        } as unknown as CommitRefView["review"],
      });
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>(async (input) => {
        const path = String(input);
        if (path.includes(ref)) return Response.json(member(0));
        if (path.includes(second)) return Response.json(member(1));
        return Response.json({ connections: [] });
      }),
    );
    const run: WorkflowRun = {
      ...receipt,
      source: "schedule",
      thread_id: "cli-thread",
      parent_thread_id: null,
      status: "awaiting_approval",
    };
    render(<RunReview run={run} close={vi.fn()} />);
    expect(await screen.findByRole("button", { name: SEND })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Reject/ })).toBeTruthy();
    expect(screen.queryByText(/no review to show/)).toBeNull();
  });

  it("keeps one Send through a receipt update while the wallet is open", async () => {
    const views = new Map([
      [ref, leg(0)],
      [second, leg(1, { action: null })],
    ]);
    const writes: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>(async (input, init) => {
        const id = [ref, second].find((key) => String(input).includes(key));
        if (!id) return Response.json({ connections: [] });
        if (init?.method === "POST") {
          writes.push(id);
          if (id === ref) {
            views.set(ref, done(0, "confirmed"));
            views.set(second, leg(1));
          } else views.set(second, done(1, "confirmed"));
        }
        return Response.json(views.get(id));
      }),
    );
    let confirm!: (value: string) => void;
    signTransaction.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          confirm = resolve;
        }),
    );
    const { rerender } = render(<RunReview run={receipt} close={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: SEND }));
    await waitFor(() => expect(signTransaction).toHaveBeenCalledTimes(1));
    const [first, next] = receipt.transactions!;
    rerender(
      <RunReview
        run={{ ...receipt, transactions: [{ ...first!, version: 3 }, next!] }}
        close={vi.fn()}
      />,
    );
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => confirm("0xsigned"));
    await waitFor(() => expect(writes).toEqual([ref, second]), {
      timeout: 3000,
    });
    expect(signTransaction).toHaveBeenCalledTimes(2);
  });

  it("reviews a single verified delegated action and refuses unrelated messages", async () => {
    const initial = parked({ chain_ref: "offchain" });
    initial.review!.request = actionReview();
    const row = {
      ...receipt.transactions![0]!,
      chain: "offchain",
      batch: ref,
      state: initial.state,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(initial)),
    );
    render(
      <RunReview run={{ ...receipt, transactions: [row] }} close={vi.fn()} />,
    );
    expect(
      await screen.findByRole("button", { name: "Sign order" }),
    ).toBeEnabled();
    expect(screen.getByText("Open ETH long")).toBeVisible();
    expect(screen.queryByText(/eip155|offchain/i)).toBeNull();
    expect(signTransaction).not.toHaveBeenCalled();

    const verified = await open(initial);
    for (const chain of ["", "1"]) {
      expect(
        reviewState(verified.handle, "cli-thread", [{ ...row, chain }]),
      ).toBe("invalid");
    }
    verified.handle.close();

    for (const request of [
      actionReview({ signer: "owner" }),
      { ...actionReview(), messageReview: undefined },
      { ...actionReview(), transactionSafety: undefined },
      {
        ...actionReview(),
        signer: "0x9999999999999999999999999999999999999999",
      },
    ]) {
      const bad = parked({ chain_ref: "offchain" });
      bad.review!.request = request;
      const { handle } = await open(bad);
      expect(reviewState(handle, "cli-thread", [row])).toBe("invalid");
      handle.close();
    }
  });

  it("refuses a stale, incomplete, rearranged or unrelated workflow batch", async () => {
    const { handle } = await openBatch("confirmed");
    const rows = receipt.transactions!;
    const matches = (requests: typeof rows) =>
      reviewState(handle, "cli-thread", requests) === "ready";
    expect(matches(rows)).toBe(true);
    expect(matches(rows.slice(1))).toBe(false);
    expect(matches([...rows].reverse())).toBe(false);
    expect(reviewState(handle, "other", rows)).toBe("invalid");
    for (const edit of [
      { signer: "other" },
      { chain: "2" },
      { version: 3 },
      { batch: "elsewhere" },
    ])
      expect(matches([{ ...rows[0]!, ...edit }, rows[1]!])).toBe(false);
  });

  it("counts a shared confirmed receipt once and ignores failed changes", () => {
    const effects = {
      balance_changes: [{ asset: "native", direction: "in", amount: "0.005" }],
    };
    const one = { ...done(0, "confirmed"), effects };
    const again = {
      ...done(1, "confirmed"),
      transaction_id: one.transaction_id,
      effects,
    };
    expect(confirmedMovements([one, again])).toMatchObject([
      { amount: "0.005" },
    ]);
    expect(
      confirmedMovements([one, { ...again, transaction_id: "new" }]),
    ).toHaveLength(2);
    expect(confirmedMovements([{ ...one, state: "failed" }, leg(1)])).toEqual(
      [],
    );
  });

  it("sends every leg from one click, then reports the batch", async () => {
    const { handle, writes } = await openBatch("confirmed");
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: SEND }));
    expect(
      await screen.findByRole(
        "heading",
        { name: "Confirmed" },
        { timeout: 3000 },
      ),
    ).toBeTruthy();
    expect(writes).toEqual([ref, second]);
    expect(signTransaction).toHaveBeenCalledTimes(2);
  });

  it("stops for another Send when a later leg's review changed", async () => {
    const { handle, writes } = await openBatch("confirmed", {
      review: { ...batchReview, digest: "digest-changed" },
    });
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: SEND }));
    expect(
      await screen.findByRole(
        "button",
        { name: "Sign transaction" },
        { timeout: 3000 },
      ),
    ).toBeTruthy();
    expect(writes).toEqual([ref]);
    expect(signTransaction).toHaveBeenCalledTimes(1);
  });

  it("gives each leg's card its own progress", async () => {
    const views = new Map([
      [ref, done(0, "confirmed")],
      [second, leg(1)],
    ]);
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) =>
      Response.json(views.get(new URL(String(input)).pathname.split("/")[3]!)),
    );
    handle = await new AomiCommits(
      new AomiClient({ baseUrl: "https://api.example", guest: false, fetch }),
    ).get(ref);
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);

    // Both members review the whole batch: one card per leg, each its own.
    const progress = screen
      .getAllByLabelText(/^Transaction preparation/)
      .map((row) => row.getAttribute("aria-label"));
    expect(progress).toEqual([
      expect.stringContaining("signing: signed"),
      expect.stringContaining("signing: not signed"),
    ]);
  });

  it("keeps the review up while a leg is in flight", async () => {
    const views = new Map([
      [ref, leg(0, { version: 3, state: "awaiting_broadcast", action: null })],
      [second, leg(1, { action: null })],
    ]);
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) =>
      Response.json(views.get(new URL(String(input)).pathname.split("/")[3]!)),
    );
    handle = await new AomiCommits(
      new AomiClient({ baseUrl: "https://api.example", guest: false, fetch }),
    ).get(ref);
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);

    expect(screen.getAllByTestId("activity-transaction")).toHaveLength(2);
    expect(screen.getByRole("region", { name: "Wallet impact" })).toBeTruthy();
  });

  it("reports a failed second leg, not the first leg's confirmation", async () => {
    const { handle } = await openBatch("failed");
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: SEND }));
    expect(
      await screen.findByRole(
        "heading",
        { name: "1 of 2 transactions confirmed" },
        { timeout: 3000 },
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/No tokens moved/)).toBeNull();
  });
});

describe("CommitSignPanel · approvals", () => {
  it("approves a parked commit with no wallet to connect, spinning in place", async () => {
    kit.identity.address = undefined;
    const { handle, writes } = await open(
      parked(),
      parked({
        version: 3,
        state: "needs_signature",
        can_approve: false,
        approval: {
          state: "approved",
          client: "mcp",
          expires_at: 1_760_530_200,
          approved_at: 1_760_529_700,
          approved_by: "portal",
        },
      }),
    );
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);

    const approve = await screen.findByRole("button", {
      name: "Sign transaction",
    });
    expect(screen.queryByRole("button", { name: "Connect wallet" })).toBeNull();
    fireEvent.click(approve);
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({
      path: `/v1/commits/${ref}/approve`,
      body: { version: 2, review_digest: "digest-2" },
    });
    expect(
      await screen.findByRole("button", { name: /Signing…/ }),
    ).toHaveProperty("disabled", true);
    expect(screen.getAllByText("Signing…")).toHaveLength(1);
    expect(signTransaction).not.toHaveBeenCalled();
  });

  it("says that Aomi tries one again that runs by itself", async () => {
    const { handle, writes } = await open(
      parked({
        state: "needs_signature",
        can_approve: false,
        approval: null,
        failure_code: "commit_rpc_unavailable",
      }),
    );
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(
      await screen.findByRole("button", { name: "Trying again" }),
    ).toHaveProperty("disabled", true);
    expect(screen.getByText("The network doesn’t answer.")).toBeTruthy();
    expect(screen.getByText("Nothing was sent yet.")).toBeTruthy();
    expect(screen.queryByText("To sign")).toBeNull();
    expect(writes).toHaveLength(0);
  });

  it("names why one that runs by itself failed", async () => {
    const { handle } = await open(
      parked({
        state: "failed",
        can_approve: false,
        approval: null,
        failure_code: "commit_wallet_gas_limit",
      }),
    );
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(
      await screen.findByText("Aomi paid all the gas it does in a day."),
    ).toBeTruthy();
    expect(screen.getByText("Nothing was sent")).toBeTruthy();
  });

  it("shows the sponsorship failure while an approved commit waits for signing", async () => {
    const waiting = {
      ...approved,
      failure_code: "commit_paymaster_data_unavailable",
    };
    const { handle, writes } = await open(waiting);
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(
      await screen.findByRole("button", { name: "Signing…" }),
    ).toHaveProperty("disabled", true);
    expect(screen.getByText("Signing is slower than usual")).toBeTruthy();
    expect(writes).toHaveLength(0);
  });

  it.each([
    [
      { code: "commit_version_conflict", status: 409 },
      "This request changed. Review it again.",
    ],
    [{ code: "commit_expired", status: 410 }, "Expired · nothing was signed"],
  ])("explains a refused approval (%o)", async (refusal, message) => {
    const { handle } = await open(parked(), refusal);
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Sign transaction" }),
    );
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it("names the bot that asked, and says when its wallet is paused", async () => {
    const { handle } = await open(parked({ notify: "telegram:77:1234" }), {
      code: "commit_wallet_paused",
      status: 403,
    });
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(
      await screen.findByText(/^From @HooditBot · expires in/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign transaction" }));
    expect(
      await screen.findByText("This wallet is paused. Nothing was signed."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
  });

  it("lets a request over a limit go once, or raises the limit while it waits", async () => {
    const held = (amount: string) =>
      rulesOf(
        { apps: [entry("uniswap", { limits: [limit("uni", { amount })] })] },
        { uni: "120" },
        { wallet: { id: "g-1", name: "Trading", standing: "active" } },
      );
    const saved: AomiRulesDraft[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        if (path.endsWith("/agent-wallets"))
          return Response.json({
            pause_all: false,
            wallets: [
              {
                id: "g-1",
                name: "Trading",
                addresses: [{ family: "evm", address: signer, wallet_id: "w" }],
                connections: [],
              },
            ],
          });
        if (path.endsWith("/rules/catalog")) return Response.json(CATALOG);
        if (path.endsWith("/rules/preview"))
          return Response.json({
            direction: "looser",
            lines: [],
            notes: [],
            sign: [],
          });
        if (path.endsWith("/g-1/rules")) {
          if (init?.method !== "POST") return Response.json(held("200"));
          saved.push(JSON.parse(String(init.body)));
          return Response.json({
            status: "applied",
            rules: held("270"),
            sign: [],
          });
        }
        return Response.json({ connections: [] });
      }),
    );
    const { handle, writes } = await open(
      parked({
        rules: {
          verdict: "ask",
          revision: 7,
          title: "70 USDC over Uniswap limit",
          coverage: "full",
          reasons: [
            {
              kind: "limit",
              needs: "tap",
              text: "Over the limit",
              chain: null,
              limit: "uni",
              raise: { limit: "uni", amount: "270" },
            },
          ],
          access: [],
          checks: [
            {
              limit: "uni",
              name: "Uniswap limit",
              token: "usdc",
              symbol: "USDC",
              amount: "200",
              used: "120",
              asked: "150",
              over: true,
              on_chain: false,
            },
          ],
        },
      } as Partial<CommitRefView>),
    );
    const refresh = vi.spyOn(handle, "refresh");
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    await screen.findByRole("button", {
      name: "70 USDC over Uniswap limit",
      expanded: true,
    });
    expect(screen.getByRole("list", { name: "Rules" })).toHaveTextContent(
      "Uniswap limit270 / 200 USDC",
    );
    fireEvent.click(await screen.findByRole("button", { name: "Raise limit" }));
    // The limit's own form, with the amount this needs.
    expect(await screen.findByDisplayValue("270")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(saved).toMatchObject([
        {
          revision: 7,
          rules: {
            apps: [{ who: "uniswap", limits: [{ id: "uni", amount: "270" }] }],
          },
        },
      ]),
    );
    // A higher limit is no yes to this trade: it is read again and waits.
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(writes).toEqual([]);
    fireEvent.click(await screen.findByRole("button", { name: "Sign once" }));
    await waitFor(() =>
      expect(writes.map((write) => write.path)).toEqual([
        expect.stringContaining("/approve"),
      ]),
    );
  });
  it("asks a session that cannot approve to sign in on Aomi", async () => {
    const { handle } = await open(parked({ can_approve: false }));
    render(<CommitSignPanel handle={handle} onClose={vi.fn()} />);
    expect(
      await screen.findByText("Sign in on Aomi to sign this."),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Sign transaction" }),
    ).toBeNull();
  });
});
