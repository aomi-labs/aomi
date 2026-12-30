import { formatDateTime } from "@/lib/format";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  CommitReview,
  CommitView,
  Display,
  Event,
  MessageReview,
} from "@aomi-labs/client";
import { actionReview } from "@/test/message-action";
import { setDetailLevel } from "@/ui/aomi/detail-level";
import { TransactionReview } from "./transaction-review";
import { HistoryRow, ToSignWell, TransactionCard } from "./transactions";
import { selectActivity } from "./model";

const SIGNER = "0x1111111111111111111111111111111111111111";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const WETH = "0x4200000000000000000000000000000000000006";
const SPENDER = "0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD";

const eligible = {
  assessment: { coverage: "supported", limitations: [] },
  decision: { eligibility: "eligible", reasonCode: "eligible" },
  authority: { eligibility: "eligible", reasonCode: "eligible" },
} as never;

function review(
  messageReview: MessageReview,
  description = "Allow USDC for Permit2",
): CommitReview {
  return {
    type: "sign",
    requestId: "evm-message:abc",
    chainFamily: "evm",
    executionKind: "evm_message",
    signer: SIGNER,
    chainId: 8453,
    description,
    payloads: [
      {
        kind: "evm_typed_data",
        typed_data: { primaryType: "Order", message: { sellToken: USDC } },
      },
    ],
    transactionSafety: eligible,
    messageReview,
  };
}

function show(request: CommitReview, chips?: Display["chips"]) {
  return render(
    <TransactionReview
      review={{ id: "cmt-message", revision: 1, request, chips }}
      onApprove={vi.fn()}
      onReject={vi.fn()}
    />,
  );
}

/** The exact signed payload, unfolded. */
const openMessage = () => {
  const toggle = screen.getByRole("button", { name: "Full message" });
  fireEvent.click(toggle);
  return toggle.parentElement!;
};

const rows = () => screen.getAllByTestId("message-effect");

afterEach(() => setDetailLevel("essential"));

describe("message commit review", () => {
  it("shows a Permit2 allowance with its spender, limit and expiry", () => {
    show(
      review({
        kind: "permit2",
        rows: [
          {
            kind: "allowance",
            token: USDC,
            spender: SPENDER,
            amount: "500000000",
            unlimited: false,
            expires_at: 1_730_000_000,
          },
        ],
        tokens: { [USDC]: { symbol: "USDC", decimals: 6 } },
      }),
    );
    expect(screen.getByText("Permission changes")).toBeInTheDocument();
    const [row] = rows();
    expect(row).toHaveTextContent("≤ 500 USDC");
    expect(row).toHaveTextContent(
      /0x3fC9…7FAD may spend token 0x8335…2913 · until /,
    );
    expect(screen.getByText("Check passed")).toBeInTheDocument();
    expect(screen.queryByText("Signing request")).not.toBeInTheDocument();
    // The rows summarize; the exact signed message is always one tap away.
    expect(
      screen.getByRole("button", { name: "Full message" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign message" })).toBeEnabled();
  });

  it.each(["request", "review"])("blocks an expired %s deadline", (source) => {
    const request = actionReview();
    if (source === "request") request.expiresAt = "2020-01-01T00:00:00Z";
    else request.messageReview!.expires_at = 1_577_836_800;
    show(request);
    expect(screen.getByText(/Request expired/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Sign / })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Reject request" }),
    ).toBeEnabled();
  });

  it("reads Permit2's never-expiring allowance as no expiry", () => {
    show(
      review({
        kind: "permit2",
        rows: [
          {
            kind: "allowance",
            token: USDC,
            spender: SPENDER,
            amount: "500000000",
            unlimited: false,
            expires_at: 2 ** 48 - 1,
          },
        ],
        tokens: { [USDC]: { symbol: "USDC", decimals: 6 } },
      }),
    );
    expect(rows()[0]).toHaveTextContent(/may spend token .* · no expiry/);
    expect(screen.getByRole("button", { name: "Sign message" })).toBeEnabled();
  });

  it.each(["0", "-1", ""])(
    "warns about a conflicting unlimited cap %j",
    (amount) => {
      show(
        review({
          kind: "permit2",
          rows: [
            {
              kind: "allowance",
              spender: SPENDER,
              token: USDC,
              amount,
              unlimited: true,
              expires_at: 2 ** 48,
            },
          ],
        }),
      );
      const row = rows()[0]!;
      expect(within(row).getByRole("alert")).toHaveTextContent("Limit unknown");
      expect(row).toHaveTextContent("expiry unknown");
      expect(row).not.toHaveTextContent(/No limit|no expiry/);
    },
  );

  it.each([
    {
      kind: "permit",
      seconds: Date.UTC(2036, 0, 15) / 1000,
      match: /signature valid until .*2036.* · no allowance expiry stated/,
    },
    {
      kind: "permit",
      seconds: undefined,
      match: /signature deadline unknown · no allowance expiry stated/,
    },
    {
      kind: "permit",
      seconds: 2 ** 48 - 1,
      match: /no signature deadline · no allowance expiry stated/,
    },
    { kind: "permit2", seconds: 0, match: /expires in the approval block/ },
    {
      kind: "permit2",
      seconds: Date.UTC(2036, 0, 15) / 1000,
      match: /until .*2036/,
    },
    { kind: "permit2", seconds: undefined, match: /expiry unknown/ },
    { kind: "permit2", seconds: -1, match: /expiry unknown/ },
    { kind: "permit2", seconds: 2 ** 48, match: /expiry unknown/ },
  ] as const)(
    "distinguishes $kind timing at $seconds",
    ({ kind, seconds, match }) => {
      show(
        review({
          kind,
          rows: [
            {
              kind: "allowance",
              token: USDC,
              spender: SPENDER,
              amount: "3",
              unlimited: false,
              expires_at: seconds,
            },
          ],
        }),
      );
      expect(rows()[0]).toHaveTextContent(match);
      if (kind === "permit")
        expect(rows()[0]).not.toHaveTextContent(
          "may spend token 0x8335…2913 · until",
        );
    },
  );

  it.each(["evm", "svm"] as const)(
    "keeps the full %s UTF-8 message beyond the preview",
    (chain) => {
      const prefix = "ë🌊".repeat(140);
      const full = prefix + " End of message <b>literal</b>";
      const bytes = new TextEncoder().encode(full);
      const base64 = btoa(String.fromCharCode(...bytes));
      const hex =
        "0x" +
        Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
          "",
        );
      const req = review({
        kind: "generic",
        rows: [{ kind: "text", text: prefix }],
      });
      if (req.type !== "sign") throw new Error("expected a message signature");
      show(
        chain === "svm"
          ? {
              ...req,
              chainFamily: "svm",
              executionKind: "svm_message",
              payloads: [{ kind: "svm_message", message_base64: base64 }],
            }
          : { ...req, payloads: [{ kind: "evm_personal", message: hex }] },
      );
      expect(rows()[0]).toHaveTextContent("Message preview");
      const detail = openMessage();
      expect(detail).toHaveTextContent("Read as text");
      expect(detail).toHaveTextContent(full);
      expect(detail.querySelector("b")).toBeNull();
      expect(detail).toHaveTextContent(chain === "svm" ? base64 : hex);
    },
  );

  it.each(["0x80", "0x686", "0xGG", "0x686i", "plain text"])(
    "preserves %s without asserting it decodes",
    (message) => {
      const req = review({ kind: "generic", rows: [] });
      if (req.type !== "sign") throw new Error("expected a message signature");
      show({ ...req, payloads: [{ kind: "evm_personal", message }] });
      const detail = openMessage();
      expect(detail).toHaveTextContent(message);
      expect(detail).not.toHaveTextContent("Read as text");
    },
  );

  it("bounds a long decoded message above its full text", () => {
    const text = "Long message ".repeat(20).trim();
    show(review({ kind: "generic", rows: [{ kind: "text", text }] }));
    expect(screen.getByText(text)).toHaveClass("line-clamp-4", "wrap-anywhere");
    expect(screen.getByRole("button", { name: "Full message" })).toBeVisible();
  });

  it("reads an unlimited allowance as no limit", () => {
    show(
      review({
        kind: "permit2",
        rows: [
          {
            kind: "allowance",
            token: USDC,
            spender: SPENDER,
            amount: "1461501637330902918203684832716283019655932542975",
            unlimited: true,
          },
        ],
        tokens: { [USDC.toLowerCase()]: { symbol: "USDC", decimals: 6 } },
      }),
    );
    expect(rows()[0]).toHaveTextContent("No limit on USDC");
    expect(rows()[0]).not.toHaveTextContent("until");
  });

  it("shows a CoW order's sell and minimum receive, raw for an unnamed token", () => {
    show(
      review(
        {
          kind: "cow_order",
          rows: [
            { kind: "sell", token: USDC, amount: "1000000" },
            {
              kind: "receive",
              token: WETH,
              amount: "250000000000000",
              minimum: true,
            },
          ],
          tokens: { [USDC]: { symbol: "USDC", decimals: 6 } },
        },
        "Sell 1 USDC on CoW",
      ),
    );
    expect(screen.getByText("Balance changes")).toBeInTheDocument();
    const [sell, receive] = rows();
    expect(sell).toHaveTextContent("You sell");
    expect(sell).toHaveTextContent("−1 USDC");
    expect(receive).toHaveTextContent("You receive at least");
    expect(receive).toHaveTextContent(
      "+250,000,000,000,000 raw units · 0x4200…0006",
    );
  });

  it("shows the full cap and minimum receive before approval", () => {
    show(
      review({
        kind: "cow_order",
        rows: [
          {
            kind: "allowance",
            token: USDC,
            spender: SPENDER,
            amount: "1000490000",
            unlimited: false,
          },
          {
            kind: "receive",
            token: USDC,
            amount: "1999510000",
            minimum: true,
          },
        ],
        tokens: { [USDC]: { symbol: "USDC", decimals: 6 } },
      }),
    );
    const [cap, receive] = rows();
    expect(cap).toHaveTextContent("≤ 1,000.49 USDC");
    expect(receive).toHaveTextContent("+1,999.51 USDC");
    expect(within(receive!).queryByRole("button")).toBeNull();
    expect(within(cap!).getByText("≤ 1,000.49")).toHaveClass("wrap-anywhere");
  });

  it("shows a sign-in request's domain and statement", () => {
    show(
      review(
        {
          kind: "sign_in",
          rows: [
            {
              kind: "sign_in",
              domain: "hoodit.agent",
              statement: "Sign in to Hoodit.",
            },
          ],
        },
        "Sign in to Hoodit",
      ),
    );
    const [row] = rows();
    expect(row).toHaveTextContent("Sign in to hoodit.agent");
    expect(row).toHaveTextContent("Sign in to Hoodit.");
  });

  it("wraps the full sign-in origin and bounds the statement", () => {
    const domain = `${"wallet.".repeat(15)}unrelated.example`;
    const statement = "Sign in. ".repeat(40).trim();
    show(
      review({
        kind: "sign_in",
        rows: [{ kind: "sign_in", domain, statement }],
      }),
    );
    const row = rows()[0]!;
    const title = within(row).getByText(`Sign in to ${domain}`);
    expect(title).toHaveClass("wrap-anywhere");
    expect(title).not.toHaveClass("truncate");
    expect(within(row).getByText(statement)).toHaveClass("line-clamp-2");
  });

  it("cannot turn an invalid signed cap into a zero or unlimited permission", () => {
    show(
      review({
        kind: "permit",
        rows: [
          {
            kind: "allowance",
            token: USDC,
            spender: SPENDER,
            amount: "-1",
            unlimited: false,
          },
        ],
      }),
    );
    const row = rows()[0]!;
    expect(within(row).getByRole("alert")).toHaveTextContent("Limit unknown");
    expect(row).not.toHaveTextContent(/Unlimited|≤/);
  });

  it("warns about a message Aomi can't read and shows what is signed", () => {
    show(
      review({
        kind: "generic",
        rows: [],
        warning:
          "Aomi can't read what this signature allows. Check it carefully.",
      }),
    );
    expect(
      screen.getByText(
        "Aomi can't read what this signature allows. Check it carefully.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryAllByTestId("message-effect")).toHaveLength(0);
    expect(
      screen.getByRole("button", { name: "Full message" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Signing request")).not.toBeInTheDocument();
  });
});

describe("message commit card", () => {
  const commit: CommitView = {
    version: 2,
    commit_id: "cmt-message",
    thread_id: "thread-1",
    stage_id: "evm-message:abc",
    chain_family: "evm",
    chain_ref: "8453",
    signer: SIGNER,
    broadcaster: "wallet",
    state: "confirmed",
    transaction_id: null,
    signature: "0xsigned",
    failure_code: null,
    batch: null,
    review: {
      version: 2,
      revision: 1,
      digest: "digest",
      request: review({ kind: "generic", rows: [] }) as never,
      legs: [],
    },
    wallet_attempt: null,
    action: null,
  };

  it("projects the commit as a Stage · Check · Commit · Signed card titled by its description", () => {
    const { transactions, history } = selectActivity([], [], [commit]);
    expect([...transactions, ...history]).toHaveLength(1);
    const tx = transactions[0]!;
    expect(tx).toMatchObject({
      kind: "message",
      label: "Allow USDC for Permit2",
    });
    // The commit's chain is the wallet's; this message names none, so no label.
    expect(tx.chainId).toBeUndefined();
    render(<TransactionCard transaction={tx} executing={false} current />);
    const card = screen.getByTestId("activity-transaction");
    expect(
      within(card).getByText("Allow USDC for Permit2"),
    ).toBeInTheDocument();
    for (const phase of ["Stage", "Check", "Commit", "Signed"])
      expect(within(card).getByText(phase)).toBeInTheDocument();
    expect(within(card).queryByText("Simulate")).not.toBeInTheDocument();
    expect(within(card).getByTitle("Signed")).toBeInTheDocument();
  });

  it.each([8453, "0x2105"])(
    "labels the EIP-712 domain network (%s)",
    (chainId) => {
      const typed = {
        ...commit,
        review: {
          ...commit.review!,
          request: {
            ...review({ kind: "generic", rows: [] }),
            payloads: [
              {
                kind: "evm_typed_data",
                typed_data: { domain: { chainId }, message: {} },
              },
            ],
          } as never,
        },
      };
      const [tx] = selectActivity([], [], [typed]).transactions;
      expect(tx.chainId).toBe(8453);
      render(<TransactionCard transaction={tx!} executing={false} current />);
      expect(screen.getByTitle("Base")).toBeInTheDocument();
    },
  );

  it("uses the signing call topic in history without replacing the review", () => {
    const topic = "Requested ETH authorization";
    const event = {
      type: "message",
      sender: "agent",
      sequence: 1,
      turn_id: "turn",
      tool_name: "authorize",
      display: { icon: "glyph:sign", title: { source: "model", done: topic } },
      tool_result: ["Sign", JSON.stringify({ commits: [commit] })],
    } as Event;
    const [row] = selectActivity(
      [event],
      [],
      [{ ...commit, display: { title: { done: "Message" } } as never }],
    ).transactions;
    expect(row.face?.title).toBe(topic);
    expect(row.label).toBe("Allow USDC for Permit2");
  });

  it("uses the verified service, topic and effects in the transaction card and history", () => {
    const request = actionReview();
    request.messageReview!.expires_at = 1_800_000_000;
    const [tx] = selectActivity(
      [],
      [],
      [
        {
          ...commit,
          review: { ...commit.review!, request },
          display: {
            title: { source: "model", done: "Requested a transfer" },
          } as never,
        },
      ],
    ).transactions;
    expect(tx.chainId).toBeUndefined();
    expect(tx.location?.package).toBe("demo/service");
    render(
      <ToSignWell>
        <TransactionCard transaction={tx} executing={false} current />
      </ToSignWell>,
    );
    const card = within(screen.getByTestId("activity-transaction"));
    expect(card.getByText("Open ETH long")).toBeVisible();
    expect(card.getByTitle("Example Testnet")).toHaveTextContent(/^Testnet$/);
    expect(card.queryByText(/Chain 1337|transfer/)).toBeNull();
    render(<HistoryRow transaction={tx} />);
    expect(
      screen.getByRole("img", { name: "Example Testnet" }),
    ).toBeInTheDocument();

    show(
      request,
      ["eth", "usdc"].map((asset) => ({
        kind: "asset" as const,
        label: asset,
        symbol: asset.toUpperCase(),
        asset,
        package: "demo/service",
        network: "testnet",
        icon: "token:" + asset + "-r123456789abc",
      })),
    );
    const panel = within(
      screen.getByRole("region", { name: "Message impact" }),
    );
    expect(panel.getByText("Estimated changes")).toBeVisible();
    const [position, margin] = panel.getAllByTestId("action-effect");
    expect(position).toHaveTextContent("ETHLong 20×+3.3238");
    expect(margin).toHaveTextContent("USDCMargin used248.75");
    expect(
      margin.querySelector(".text-aomi-danger, .text-aomi-success"),
    ).toBeNull();
    for (const [element, asset] of [
      [position, "eth"],
      [margin, "usdc"],
    ] as const) {
      const mark = element.querySelector("[data-token-mark]");
      expect(mark).toHaveAttribute(
        "data-token-mark",
        expect.stringContaining(`/api/tokens/${asset}-r123456789abc/icon`),
      );
      expect(mark).toHaveAttribute(
        "data-token-badge",
        expect.stringContaining("/api/packages/demo%2Fservice/icon"),
      );
    }
    expect(screen.getByText("Worst price $1,504.28")).toBeVisible();
    expect(screen.queryByText(/transaction fee|gas|network fee/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Order details" })).toBeNull();
    act(() => setDetailLevel("pro"));
    expect(screen.queryByText("Agent key")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Order details" }));
    expect(screen.getByText("Agent key")).toBeVisible();
    expect(screen.getByText(SIGNER)).toBeVisible();
    expect(screen.getByText("007")).toBeVisible();
    expect(screen.getByText("Request expires")).toBeVisible();
    expect(screen.getByText(formatDateTime(1_800_000_000))).toBeVisible();
    expect(screen.getByText(/"chainId": 1337/)).toBeVisible();
  });

  it("shows permission terms before an owner signs, with no fake balance changes", () => {
    const request = actionReview({
      signer: "owner",
      action: "authorize",
      title: "Authorize access",
      terms: "Can place orders until 20 Jan 2027. Funds are at risk.",
      effects: [],
    });
    show(request);
    expect(screen.getByText("Permission changes")).toBeVisible();
    expect(screen.getByText(/Funds are at risk/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Sign authorization" }),
    ).toBeEnabled();
    expect(
      screen.getByLabelText(`Signing wallet ${request.signer}`),
    ).toBeVisible();
    expect(
      screen.queryByText(/Estimated changes|Signature only|Agent key/),
    ).toBeNull();
  });

  it("keeps verified titles and terms for new service actions with a neutral button", () => {
    const title = "Publish account update";
    const terms = "Visible to everyone in the workspace.";
    const request = actionReview({
      signer: "owner",
      action: "publish",
      title,
      terms,
      effects: [],
    });
    const [tx] = selectActivity(
      [],
      [],
      [{ ...commit, review: { ...commit.review!, request } }],
    ).transactions;
    expect(tx.label).toBe(title);
    show(request);
    expect(screen.getByText(terms)).toBeVisible();
    expect(screen.getByRole("button", { name: "Sign action" })).toBeEnabled();
  });

  it("keeps an unknown token off the canonical icon route and doesn't parse labels as instructions", () => {
    const request = actionReview({
      action: "transfer",
      effects: [
        {
          kind: "balance",
          asset: "",
          symbol: "ETH",
          label: "Transfer",
          amount: "-1.0000123456789",
          estimated: false,
        },
      ],
    });
    show(request);
    const effect = screen.getByTestId("action-effect");
    const mark = effect.querySelector("[data-token-mark]");
    expect(mark).toHaveAttribute("data-token-mark", "generic");
    expect(mark).toHaveAttribute("data-token-symbol", "ET");
    expect(mark).toHaveAttribute(
      "data-token-badge",
      expect.stringContaining("/api/packages/demo%2Fservice/icon"),
    );
    expect(effect.querySelector(".text-aomi-danger")).toBeTruthy();
    fireEvent.click(within(effect).getByTitle("1.0000123456789"));
    expect(effect).toHaveTextContent("−1.0000123456789");
  });

  it.each(["missing host check", "unsupported effect"])(
    "reports an inconclusive review for a %s",
    (issue) => {
      const request = actionReview();
      if (issue === "missing host check") {
        request.transactionSafety!.assessment.checks = [];
      } else {
        const row = request.messageReview!.rows[0];
        if (row.kind !== "action") throw new Error("Missing test action");
        Object.assign(row.effects[0], { kind: "future" });
      }
      show(request);
      expect(screen.queryByTestId("action-effect")).toBeNull();
      expect(screen.queryByText("Check passed")).toBeNull();
      expect(screen.getByText("Couldn’t verify this action.")).toBeVisible();
      expect(screen.getByText("Check inconclusive")).toBeVisible();
      expect(screen.queryByRole("button", { name: /^Sign/ })).toBeNull();
      expect(
        screen.getByRole("button", { name: "Reject request" }),
      ).toBeEnabled();
    },
  );

  it("omits the network label when none is known", () => {
    const [tx] = selectActivity([], [], [commit]).transactions;
    render(<TransactionCard transaction={tx!} executing={false} current />);
    const card = screen.getByTestId("activity-transaction");
    expect(card).not.toHaveTextContent(/Ethereum|Base|Solana|Chain/);
  });
});
