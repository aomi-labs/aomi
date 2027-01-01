import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BaseIcon, SolanaIcon } from "@/icons/chain-icons";
import type { Action, CommitView, Display, Event } from "@aomi-labs/client";
import { selectActivity, type ActivityTransaction } from "./model";
import {
  HistoryRow,
  ToSignWell,
  signingState,
  TransactionCard,
  transactionProgress,
} from "./transactions";
import { balanceChangeNetwork } from "./presentation";
import { CircleIcon, ListChecksIcon, SignatureIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";

function renderTransaction(overrides: Partial<ActivityTransaction>) {
  return render(
    <TransactionCard
      transaction={{
        id: "transaction",
        turnId: "turn",
        family: "svm",
        label: "Send SOL to self",
        kind: "transfer",
        raw: {},
        stage: "staged",
        ...overrides,
      }}
      executing={false}
      current={false}
    />,
  );
}

describe("transaction network chip", () => {
  it.each<[Partial<ActivityTransaction>, string, typeof SolanaIcon]>([
    [{ cluster: "mainnet-beta" }, "Solana", SolanaIcon],
    [{ cluster: "mainnet" }, "Solana", SolanaIcon],
    [{ cluster: "devnet" }, "Solana Devnet", SolanaIcon],
    [{ cluster: "testnet" }, "Solana Testnet", SolanaIcon],
    [{ cluster: "solana:mainnet" }, "Solana", SolanaIcon],
    [{ cluster: "solana:devnet" }, "Solana Devnet", SolanaIcon],
    [{ cluster: "solana:testnet" }, "Solana Testnet", SolanaIcon],
    [{ cluster: undefined }, "Solana", SolanaIcon],
    [
      { cluster: "localnet", stage: "committed" },
      "Solana Localnet",
      SolanaIcon,
    ],
    [{ family: "evm", chainId: 8453 }, "Base", BaseIcon],
  ])("shows the network for %j as %s", (overrides, label, Icon) => {
    renderTransaction(overrides);

    const chip = screen.getByTitle(label);
    expect(chip).toHaveTextContent(label);
    expect(chip?.querySelector("svg")?.outerHTML).toBe(
      render(<Icon className="size-3 shrink-0" />).container.innerHTML,
    );
  });

  it("names a Solana balance change's network like the card does", () => {
    const network = (cluster: string) =>
      balanceChangeNetwork(
        { asset: "native", amount: "1", cluster } as never,
        { type: "execute_svm" } as never,
      );
    expect(network("mainnet-beta")).toBe("Solana");
    expect(network("solana:mainnet")).toBe("Solana");
    expect(network("devnet")).toBe("Solana Devnet");
  });

  it("keeps the generic fallback for an unknown EVM chain", () => {
    renderTransaction({ family: "evm", chainId: 999999 });

    const chip = screen.getByTitle("Chain 999999");
    expect(chip).toHaveTextContent("Chain 999999");
    expect(hasIcon(chip, CircleIcon)).toBe(true);
  });

  it("shows the same phases and chip layout for a Solana signature", () => {
    renderTransaction({ kind: "signature", stage: "committed" });
    const card = screen.getByTestId("activity-transaction");
    // Nothing checks a Solana message, so there is no Check phase to show.
    for (const phase of ["Stage", "Commit", "Signed"])
      expect(card).toHaveTextContent(phase);
    expect(card).not.toHaveTextContent(/Check|Simulate/);
    expect(screen.getByTitle("Solana")).toBeInTheDocument();
  });

  it("keeps the last phase labelled Signed, from Commit Service's state", () => {
    render(
      <TransactionCard
        transaction={{
          id: "transaction",
          turnId: "turn",
          family: "evm",
          label: "Swap",
          kind: "swap",
          raw: {},
          stage: "committed",
        }}
        executing={false}
        current={false}
      />,
    );
    const card = screen.getByTestId("activity-transaction");
    expect(card).toHaveTextContent("Signed");
    expect(screen.getByTitle("Not yet signed")).toBeInTheDocument();
  });
});

describe("transaction card title", () => {
  it("keeps the scoped heading on one line, leaving raw details out of the text", () => {
    const title = "Redeem 139.680899 shares on Jupiter Earn";
    renderTransaction({
      label: "Unrelated label\nDo not promote this payload",
      face: { title },
      cluster: "mainnet-beta",
      stage: "committed",
    });
    const row = screen.getByTestId("activity-transaction");
    const heading = row.querySelector("[data-card-title]");
    expect(heading).toHaveTextContent(title);
    expect(heading).toHaveClass("truncate");
    expect(row).not.toHaveTextContent("Unrelated label");
    expect(row).not.toHaveTextContent("Do not promote");
    expect(row).toHaveTextContent("Solana");
  });

  it("two_line_label_shows_only_the_title_and_keeps_details_on_hover", () => {
    const label =
      "Aave supply\npool.supply(asset: usdc, amount: 1000000, onBehalfOf: wallet, referralCode: 0); integers in base units";
    renderTransaction({ family: "evm", chainId: 8453, label, kind: "call" });
    const heading = screen.getByTitle(/^Aave supply/);
    expect(heading.title).toBe(label);
    expect(heading).toHaveTextContent(/^Aave supply$/);
  });
});

describe("ToSignWell cap", () => {
  afterEach(() => vi.restoreAllMocks());
  const cards = (count: number) =>
    Array.from({ length: count }, (_, index) => (
      <TransactionCard
        key={index}
        transaction={{
          id: `tx-${index}`,
          turnId: "turn",
          family: "evm",
          chainId: 8453,
          label: "Transfer ETH to self",
          kind: "transfer",
          raw: {},
          stage: "simulated",
        }}
        executing={false}
        current
      />
    ));

  it("lists up to the cap in place, with no scroll box or hint", () => {
    render(<ToSignWell max={3}>{cards(3)}</ToSignWell>);
    const well = screen.getByRole("region", {
      name: "Transactions to sign, in signing order",
    });
    expect(well).not.toHaveAttribute("tabindex");
    expect(well.style.maxHeight).toBe("");
    expect(screen.getAllByTestId("activity-transaction")).toHaveLength(3);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("past the cap, scrolls the rest inside a focusable box and says how many are below", () => {
    render(<ToSignWell max={3}>{cards(5)}</ToSignWell>);
    const well = screen.getByRole("region", {
      name: "Transactions to sign, in signing order: 5, up to 3 shown at a time",
    });
    expect(well).toHaveAttribute("tabindex", "0");
    expect(well.className).toMatch(/\boverflow-y-auto\b/);
    // Three rows and a peek of the fourth; the box never grows past that.
    expect(well.style.maxHeight).toBe(`${3 * 80 + 28}px`);
    // jsdom has no layout. Model a 268px viewport and five measured rows.
    const rows = screen.getAllByTestId("activity-transaction");
    const ends = [80, 160, 240, 320, 400];
    vi.spyOn(well, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 280, 268),
    );
    rows.forEach((row, i) => {
      vi.spyOn(row, "getBoundingClientRect").mockImplementation(
        () => new DOMRect(0, -well.scrollTop, 280, ends[i]!),
      );
    });
    fireEvent.scroll(well);
    expect(screen.getByRole("button", { name: "+2 more" })).toBeInTheDocument();
    const fade = well.parentElement!.querySelector(
      '[data-scroll-fade="bottom"]',
    )!;
    expect(fade.className).toContain("opacity-100");

    // Scrolled to the end: the hint offers the way back, the fade goes.
    well.scrollTop = 132;
    fireEvent.scroll(well);
    expect(
      screen.getByRole("button", { name: "All 5 shown · back to top" }),
    ).toBeInTheDocument();
    expect(fade.className).toContain("opacity-0");
  });

  it("moves along to the transaction whose turn it is", () => {
    const scrollTo = vi.fn();
    HTMLElement.prototype.scrollTo = scrollTo;
    const view = render(<ToSignWell max={1}>{cards(3)}</ToSignWell>);
    expect(scrollTo).not.toHaveBeenCalled();
    view.rerender(
      <ToSignWell max={1} at={1}>
        {cards(3)}
      </ToSignWell>,
    );
    expect(scrollTo).toHaveBeenLastCalledWith(
      expect.objectContaining({ top: 80 }),
    );
  });
});

describe("card headings from the host's display", () => {
  const meta = (sequence: number) => ({
    sequence,
    turn_id: "turn-1",
    event_id: `e-${sequence}`,
    occurred_at: sequence,
  });
  const shownAs = (
    title: string,
    icon: Display["icon"] = "glyph:sign",
  ): Display => ({
    icon,
    title: { running: title, done: title, source: "host" },
    tier: 1,
    chips: [{ kind: "text", icon: "glyph:x", label: "off-chain" }],
  });
  const step = (
    sequence: number,
    name: string,
    result: unknown,
    display: Display,
  ): Event => ({
    ...meta(sequence),
    type: "message",
    sender: "agent",
    content: "",
    tool_name: name,
    tool_result: [name, JSON.stringify(result)],
    display,
  });
  const solStage = (id: number, description: string) =>
    step(
      id,
      "svm_stage_ix",
      {
        ix_ids: [id],
        instructions: [
          {
            payer: "So1",
            cluster: "mainnet-beta",
            description,
            pending_ix_id: id,
            current_lifecycle: "queued",
          },
        ],
      },
      shownAs(description),
    );
  const commit = (patch: Partial<CommitView>): CommitView => ({
    version: 1,
    commit_id: "c-1",
    thread_id: "thread-1",
    stage_id: "svm:1,2",
    chain_family: "svm",
    chain_ref: "mainnet-beta",
    signer: "So1",
    broadcaster: "hosted",
    state: "awaiting_approval",
    transaction_id: null,
    failure_code: null,
    batch: null,
    review: null,
    wallet_attempt: null,
    action: null,
    display: shownAs("Transfer SOL"),
    ...patch,
  });
  const headings = (container: HTMLElement) =>
    [...container.querySelectorAll("[data-card-title]")].map(
      (title) => title.textContent,
    );

  it("gives each leg of one Solana commit its own heading, To sign and in History", () => {
    const events = [
      solStage(1, "Transfer SOL"),
      solStage(2, "Transfer SOL back"),
    ];
    const live = selectActivity(events, [], [commit({})]);
    const toSign = render(
      <>
        {live.transactions.map((tx) => (
          <TransactionCard
            key={tx.id}
            transaction={tx}
            executing={false}
            current
          />
        ))}
      </>,
    );
    expect(headings(toSign.container)).toEqual([
      "Transfer SOL",
      "Transfer SOL back",
    ]);
    toSign.unmount();

    const done = selectActivity(
      [
        ...events,
        {
          ...meta(9),
          turn_id: "turn-2",
          type: "message",
          sender: "user",
          content: "next",
        },
      ] as Event[],
      [],
      [commit({ state: "confirmed" })],
    );
    const history = render(
      <>
        {done.history.map((tx) => (
          <HistoryRow key={tx.id} transaction={tx} />
        ))}
      </>,
    );
    expect(headings(history.container)).toEqual([
      "Transfer SOL",
      "Transfer SOL back",
    ]);
  });

  it("G7: an expired commit reads Expired in History, never Failed", () => {
    const { container } = render(
      <>
        {(["expired", "failed"] as const).map((state) => (
          <HistoryRow
            key={state}
            transaction={{
              id: state,
              turnId: "turn",
              family: "svm",
              label: "Swap SOL",
              kind: "swap",
              raw: {},
              stage: "committed",
              commit: commit({ commit_id: state, state }),
            }}
          />
        ))}
      </>,
    );
    const [expired, failed] = [...container.children] as HTMLElement[];
    expect(expired).toHaveTextContent("Expired");
    expect(expired).not.toHaveTextContent("Failed");
    expect(expired!.querySelector(".text-aomi-danger")).toBeNull();
    expect(failed).toHaveTextContent("Failed");
  });

  it.each([
    ["applied", {}, "Partially filled"],
    ["unknown", {}, "Unconfirmed"],
    ["pending", {}, "Confirming"],
    ["rejected", {}, "Rejected"],
    ["applied", { request_id: "other" }, "Confirming"],
  ])("shows what the service said for %s %j", (outcome, change, word) => {
    const { container } = render(
      <HistoryRow
        transaction={{
          id: "service",
          turnId: "turn",
          family: "evm",
          kind: "message",
          stage: "committed",
          label: "Open ETH long",
          raw: {},
          location: {
            package: "example/service",
            name: "Example",
            network: "testnet",
          },
          commit: commit({
            commit_id: "service",
            state: "confirmed",
            service_receipt: {
              request_id: "service",
              outcome,
              presentation: {
                label: "Partially filled",
                detail: "0.5 ETH at $1450.10",
              },
              ...change,
            },
          }),
        }}
      />,
    );
    expect(screen.getByText(word)).toBeVisible();
    expect(screen.queryByTitle("0.5 ETH at $1450.10") !== null).toBe(
      word === "Partially filled",
    );
    expect(screen.getByLabelText(/^Example/)).toBeVisible();
    expect(container.querySelector("a")).toBeNull();
  });

  it("names the exchange once in a card, so its title fits", () => {
    render(
      <TransactionCard
        transaction={{
          id: "key",
          turnId: "turn",
          family: "evm",
          label: "Authorize Example",
          kind: "message",
          raw: {},
          stage: "committed",
          location: {
            package: "example/service",
            name: "Example",
            network: "testnet",
          },
          commit: commit({ state: "needs_signature" }),
        }}
        executing={false}
        current={false}
      />,
    );
    expect(screen.getByText("Authorize Example")).toBeInTheDocument();
    expect(screen.getByTitle("Example Testnet")).toHaveTextContent(/^Testnet$/);
  });

  it("paints the commit step red when a sent transaction failed, not Simulate", () => {
    render(
      <TransactionCard
        transaction={{
          id: "swap",
          turnId: "turn",
          family: "evm",
          label: "Swap",
          kind: "swap",
          raw: {},
          stage: "committed",
          commit: commit({ state: "failed" }),
        }}
        executing={false}
        current={false}
      />,
    );
    expect(screen.getByText("Commit")).toHaveClass("text-aomi-danger");
    expect(screen.getByText("Simulate")).not.toHaveClass("text-aomi-danger");
  });

  const batchLeg = (patch: Partial<CommitView>) => (
    <TransactionCard
      transaction={{
        id: "supply",
        turnId: "turn",
        family: "evm",
        label: "Supply",
        kind: "call",
        raw: {},
        stage: "committed",
        commit: commit(patch),
      }}
      executing={false}
      stopped
      current
    />
  );

  it("says No gas where a batch stopped, and leaves its later steps unsent", () => {
    render(
      batchLeg({
        state: "failed",
        failure_code: "commit_send_insufficient_funds",
      }),
    );
    expect(screen.getByText("No gas")).toHaveClass("text-aomi-danger");
    cleanup();
    render(
      batchLeg({ state: "failed", failure_code: "commit_wallet_needs_sol" }),
    );
    expect(screen.getByText("Low SOL")).toHaveClass("text-aomi-danger");
    cleanup();
    render(
      batchLeg({ state: "failed", failure_code: "commit_dependency_failed" }),
    );
    expect(screen.queryByText("No gas")).toBeNull();
    expect(screen.getByText("Commit")).not.toHaveClass("text-aomi-danger");
    cleanup();
    // Approved with its batch long ago, but never its turn.
    render(
      batchLeg({
        state: "needs_signature",
        signing_mode: "auto",
        approval: {
          state: "approved",
          client: "portal",
          expires_at: 2,
          approved_at: 1,
          approved_by: "portal",
        },
      }),
    );
    expect(screen.getByText("Commit")).not.toHaveClass("text-aomi-danger");
  });

  it("says that Aomi tries again, never that it waits for a signature", () => {
    const auto = (failure_code: string | null) => ({
      commit: {
        state: "needs_signature",
        signing_mode: "auto",
        failure_code,
      } as CommitView,
    });
    expect(signingState([auto(null)]).label).toBe("Signing…");
    expect(
      signingState([auto(null), auto("commit_rpc_unavailable")]).label,
    ).toBe("Trying again");
  });

  it("does not read as signed before the network took it", () => {
    const at = (state: CommitView["state"]) =>
      transactionProgress({
        id: "supply",
        turnId: "turn",
        family: "evm",
        label: "Supply",
        kind: "call",
        raw: {},
        stage: "committed",
        commit: commit({ state }),
      }).signed;
    expect(at("awaiting_broadcast")).toBe(false);
    expect(at("submitted")).toBe(true);
    expect(at("confirmed")).toBe(true);
  });

  it("stops a commit that would fail at Simulate", () => {
    render(
      <TransactionCard
        transaction={{
          id: "supply",
          turnId: "turn",
          family: "evm",
          label: "Supply",
          kind: "call",
          raw: {},
          stage: "committed",
          commit: commit({
            state: "needs_signature",
            review: {
              version: 1,
              revision: 1,
              digest: "d",
              legs: [],
              request: {
                type: "execute_evm",
                transactions: [],
                simulation: { status: "failed" },
              },
            } as never,
          }),
        }}
        executing={false}
        current
      />,
    );
    expect(screen.getByText("Simulate")).toHaveClass("text-aomi-danger");
    expect(screen.getByText("Commit")).not.toHaveClass("font-medium");
  });

  it("greys the way a rejected transaction came: only its last stop is red", () => {
    render(
      <TransactionCard
        transaction={{
          id: "swap",
          turnId: "turn",
          family: "evm",
          label: "Swap",
          kind: "swap",
          raw: {},
          stage: "committed",
          commit: commit({ state: "rejected" }),
        }}
        executing={false}
        current
      />,
    );
    const card = screen.getByTestId("activity-transaction");
    expect(card.querySelector("[class*=aomi-accent]")).toBeNull();
    expect(card.querySelectorAll(".bg-aomi-danger")).toHaveLength(1);
    expect(screen.getByText("Signed")).toHaveClass("text-aomi-danger");
  });

  it("G9: a commit failed only by its expired dependency reads Expired", () => {
    const { container } = render(
      <HistoryRow
        transaction={{
          id: "swap",
          turnId: "turn",
          family: "svm",
          label: "Swap SOL",
          kind: "swap",
          raw: {},
          stage: "committed",
          commit: commit({
            state: "failed",
            failure_code: "commit_dependency_failed",
          }),
        }}
      />,
    );
    expect(container).toHaveTextContent("Expired");
    expect(container).not.toHaveTextContent("Failed");
    expect(container.querySelector(".text-aomi-danger")).toBeNull();
  });

  it("an expired commit whose wallet request is open asks to check the wallet, not Expired", () => {
    const { container } = render(
      <HistoryRow
        transaction={{
          id: "late",
          turnId: "turn",
          family: "evm",
          label: "Send ETH",
          kind: "transfer",
          raw: {},
          stage: "committed",
          commit: commit({
            commit_id: "late",
            state: "expired",
            wallet_attempt: {
              attempt_id: "a1",
              transport: "send_calls",
              state: "awaiting_wallet",
              transaction_id: null,
              failure_code: null,
            },
          }),
        }}
      />,
    );
    expect(container).toHaveTextContent("Check your wallet");
    expect(container).not.toHaveTextContent("Expired");
  });

  it("RV-WIDGET2 A7: a leg seen alone keeps its own heading, not its commit's", () => {
    // Only stage 2 of the `svm:1,2` commit is in the loaded event page.
    const partial = selectActivity(
      [solStage(2, "Transfer SOL back")],
      [],
      [commit({})],
    );
    expect(partial.transactions.map((tx) => tx.face?.title)).toEqual([
      "Transfer SOL back",
    ]);
  });

  it("RV-WIDGET3 B2: one Action assembling both legs owns the commit's heading and icon", () => {
    const ix = (id: number, description: string, data: string) =>
      step(
        id,
        "svm_stage_ix",
        {
          ix_ids: [id],
          instructions: [
            {
              payer: "So1",
              cluster: "mainnet-beta",
              program_id: `program-${id}`,
              data_base64: data,
              accounts: [],
              description,
              pending_ix_id: id,
              current_lifecycle: "queued",
            },
          ],
        },
        shownAs(description, id === 1 ? "glyph:approve" : "glyph:prepare"),
      );
    const wallet: Event = {
      ...meta(3),
      type: "action",
      id: "a-1",
      revision: 1,
      state: "pending",
      created_at: 3,
      expires_at: null,
      result: null,
      request: {
        type: "execute_svm",
        transactions: [
          {
            payer: "So1",
            cluster: "mainnet-beta",
            version: "v0",
            description: "",
            kind: "swap",
            instructions: [
              {
                program_id: "program-1",
                data_base64: "AQ==",
                accounts: [],
                description: "Approve delegate",
              },
              {
                program_id: "program-2",
                data_base64: "Ag==",
                accounts: [],
                description: "Swap SOL",
              },
            ],
          },
        ],
      },
    } as unknown as Event;
    const assembled = selectActivity(
      [ix(1, "Approve delegate", "AQ=="), ix(2, "Swap SOL", "Ag=="), wallet],
      [],
      [commit({ display: shownAs("Swap SOL for USDC", "glyph:prepare") })],
    );
    expect(assembled.transactions.map((tx) => tx.face)).toEqual([
      { title: "Swap SOL for USDC", icon: "glyph:prepare" },
    ]);
  });

  it("titles an unlabeled EVM stage with its stage display, and its commit's once committed", () => {
    const stage = step(
      1,
      "evm_stage_tx",
      {
        pending_tx_id: 1,
        chain_id: 8453,
        current_lifecycle: "queued",
        from: "0x1",
        to: "0x2",
        value: "1",
        data: "0x",
      },
      shownAs("Send 1 wei"),
    );
    const staged = selectActivity([stage]);
    const card = render(
      <TransactionCard
        transaction={staged.transactions[0]!}
        executing={false}
        current
      />,
    );
    expect(headings(card.container)).toEqual(["Send 1 wei"]);
    expect(hasIcon(card.container, SignatureIcon)).toBe(true);
    card.unmount();

    const committed = selectActivity(
      [stage],
      [],
      [
        commit({
          stage_id: "evm:1",
          chain_family: "evm",
          chain_ref: "8453",
          display: shownAs("Send 1 wei to Alice", "glyph:sign"),
        }),
      ],
    );
    const row = render(
      <TransactionCard
        transaction={committed.transactions[0]!}
        executing={false}
        current
      />,
    );
    expect(headings(row.container)).toEqual(["Send 1 wei to Alice"]);
  });

  it("keeps a legacy Action with no stage step on the neutral mark", () => {
    const action = {
      ...meta(1),
      type: "action",
      id: "a1",
      revision: 1,
      state: "pending",
      created_at: 1,
      expires_at: null,
      result: null,
      request: {
        type: "execute_evm",
        transactions: [
          {
            chain_id: 84532,
            from: "0x1",
            to: "0x2",
            value: "1",
            data: "0x",
            label: "Send 1 wei",
            kind: "transfer",
          },
        ],
        simulation: {
          status: "passed",
          balanceChanges: [],
          approvals: [],
          fees: [],
          guards: [],
        },
      },
    } as unknown as Action;
    const [tx] = selectActivity([], [action]).transactions;
    const { container } = render(
      <TransactionCard transaction={tx!} executing={false} current />,
    );
    expect(headings(container)).toEqual(["Send 1 wei"]);
    expect(
      container
        .querySelector("[data-card-mark]")
        ?.getAttribute("data-card-mark"),
    ).toBe("transfer");
    expect(hasIcon(container, ListChecksIcon)).toBe(true);
  });
});
