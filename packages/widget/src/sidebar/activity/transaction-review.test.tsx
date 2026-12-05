import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionRequest } from "@aomi-labs/client";
import { TransactionReview } from "./transaction-review";
import { simulation } from "./test-fixtures";

const SIGNER = "0x1111111111111111111111111111111111111111";
const transactions = (count: number): ActionRequest => ({
  type: "execute_evm",
  transactions: Array.from({ length: count }, (_, index) => ({
    chain_id: 8453,
    from: SIGNER,
    to: "0x2222222222222222222222222222222222222222",
    data: `0x0${index}`,
    label: `Swap ${index + 1}`,
    kind: "swap",
  })),
  simulation: simulation(),
});
const message: ActionRequest = {
  type: "sign",
  requestId: "evm-message:abc",
  chainFamily: "evm",
  executionKind: "evm_message",
  signer: SIGNER,
  chainId: 8453,
  description: "Sign in to Hoodit",
  payloads: [{ kind: "evm_personal", message: "Sign in to Hoodit." }],
};

function show(
  request: ActionRequest,
  props: Partial<Parameters<typeof TransactionReview>[0]> = {},
) {
  return render(
    <TransactionReview
      review={{ id: "review", revision: 1, request }}
      onApprove={vi.fn()}
      onReject={vi.fn()}
      {...props}
    />,
  );
}

describe("TransactionReview labels", () => {
  afterEach(cleanup);

  it("names what the group does, singular and plural", () => {
    show(transactions(1));
    expect(
      screen.getByRole("button", { name: "Send transaction" }),
    ).toBeEnabled();
    cleanup();
    show(transactions(3));
    expect(
      screen.getByRole("button", { name: "Send 3 transactions" }),
    ).toBeEnabled();
    cleanup();
    show(message, { approving: true });
    expect(screen.getByRole("button", { name: "Signing…" })).toBeDisabled();
  });

  it("says the wallet asks several times only when it really does", () => {
    show(transactions(2), { prompts: 2 });
    expect(screen.getByTitle("2 signatures, in order")).toBeInTheDocument();
    cleanup();
    show(transactions(2), { prompts: 1 });
    expect(screen.queryByText(/signatures, in order/)).toBeNull();
  });

  it("splits off Submit all only while idle", () => {
    const queued = {
      onApproveAll: vi.fn(),
      batchProgress: { current: 1, total: 2 },
    };
    const { rerender } = show(transactions(2), queued);
    expect(screen.getByRole("button", { name: "Send 1 of 2" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Send all" })).toBeEnabled();

    rerender(
      <TransactionReview
        review={{ id: "review", revision: 1, request: transactions(2) }}
        onApprove={vi.fn()}
        onReject={vi.fn()}
        submitting
        {...queued}
      />,
    );
    expect(screen.getByRole("button", { name: "Sending…" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Send all" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Working/ })).toBeNull();
  });

  it("shows the simulated fee in full beside its rounded summary", () => {
    const request = transactions(1);
    show({
      ...request,
      simulation: {
        ...simulation(),
        fees: [
          { asset: "native", amount: "12345000", decimals: 9, symbol: "SOL" },
        ],
      },
    } as ActionRequest);
    expect(screen.getByText("~0.01235 SOL fee")).toBeInTheDocument();
    expect(screen.getByText("· simulated 0.012345 SOL")).toBeInTheDocument();
  });

  it("shows the host's network fee after the signing wallet, on its line", () => {
    const request = transactions(1);
    show({
      ...request,
      simulation: { ...simulation(), networkFee: "0.0000014 ETH (< $0.01)" },
    } as ActionRequest);
    const fee = screen.getByTitle("Network fee ≈ 0.0000014 ETH (< $0.01)");
    expect(fee).toHaveTextContent("· Fee ≈ 0.0000014 ETH (< $0.01)");
    expect(fee.parentElement).toBe(
      screen.getByLabelText(`Signing wallet ${SIGNER}`).parentElement,
    );
    expect(fee).toHaveClass("truncate");
  });

  it("names the signing wallet as the trace's pill does, then the fee", () => {
    const request = {
      ...transactions(1),
      simulation: { ...simulation(), networkFee: "0.0000014 ETH (< $0.01)" },
    } as ActionRequest;
    show(request, {
      review: {
        id: "review",
        revision: 1,
        request,
        chips: [
          {
            kind: "wallet",
            label: "Rabby",
            icon: "wallet:rabby",
            address: SIGNER.toUpperCase().replace("0X", "0x"),
          },
        ],
      },
    });
    const line = screen.getByLabelText(
      `Signing wallet ${SIGNER}`,
    ).parentElement!;
    expect(line).toHaveTextContent(
      "Rabby · 0x1111…1111· Fee ≈ 0.0000014 ETH (< $0.01)",
    );
  });

  it("limited_coverage_reason_shown_beside_approve", () => {
    const request = transactions(1);
    show({
      ...request,
      transactionSafety: {
        assessment: {
          version: 1,
          candidateDigest: "candidate",
          assessmentDigest: "assessment",
          registryVersion: "1",
          state: "complete",
          coverage: "generic",
          supportedOperationCount: 0,
          totalOperationCount: 1,
          checks: [],
          findings: [],
          limitations: [
            {
              code: "unsupported_operation",
              operationIds: ["0"],
              message:
                "This deployment and operation has no supported guard profile",
            },
          ],
        },
        decision: {
          mode: "balanced",
          policyRevision: 1,
          assessmentDigest: "assessment",
          eligibility: "eligible",
          reasonCode: "simulation_passed",
          bypassedFindingIds: [],
          bypassedRequirements: [],
        },
        authority: { eligibility: "eligible", reasonCode: "authority_valid" },
        simulationStatus: "passed",
      },
    });
    expect(screen.getByText("Simulation passed")).toBeInTheDocument();
    // Simulation and coverage share one line; the reason opens on a click.
    const checks = screen.getByRole("button", {
      name: /Simulation passed.*Limited coverage/,
    });
    expect(checks).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.getByText(
        "This deployment and operation has no supported guard profile",
      ),
    ).not.toBeVisible();
    fireEvent.click(checks);
    expect(
      screen.getByText(
        "This deployment and operation has no supported guard profile",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Send transaction" }),
    ).toBeEnabled();
    cleanup();
    show(request);
    expect(screen.queryByText(/Limited coverage/)).toBeNull();
  });
});

// jsdom has no layout, so this pins what keeps every label on one line
// (checked in a browser at 352 to 270 px rails, FX-U): the short forms a
// narrow card switches to, nowrap 40 px buttons, and ellipsis as last resort.
describe("TransactionReview labels stay on one line", () => {
  afterEach(cleanup);

  it("has a short form for each label and never lets a button wrap", () => {
    const { container } = show(transactions(3), { prompts: 3 });
    const send = screen.getByRole("button", { name: "Send 3 transactions" });
    expect(send).toHaveTextContent("Send 3 transactionsSend 3");
    expect(send.className).toMatch(/(^|\s)h-10(\s|$)/);
    expect(send.className).toMatch(/\bwhitespace-nowrap\b/);
    expect(send.className).not.toMatch(/\bwhitespace-normal\b/);
    expect(
      container.querySelector("[data-testid] footer")?.className,
    ).toContain("grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]");
    // The review is the container the short forms answer to.
    expect(screen.getByTestId("aomi-tx-review").className).toContain(
      "@container/review",
    );
    const short = within(send).getByText("Send 3");
    expect(short).toHaveAttribute("aria-hidden", "true");
    expect(short.className).toContain("@max-[17.5rem]/review:inline");
    // The meta line: addresses shorten, then truncate; the count stays.
    const signer = screen.getByLabelText(`Signing wallet ${SIGNER}`);
    expect(signer).toHaveTextContent("0x111111…111111");
    expect(signer.parentElement!.className).toMatch(/\bwhitespace-nowrap\b/);
    expect(signer.parentElement!.className).not.toMatch(/\bflex-wrap\b/);
    expect(screen.getByTitle("3 signatures, in order")).toHaveTextContent(
      "3 signatures",
    );
  });

  it("says Sending… while a send is out, whatever the caller calls it", () => {
    show(transactions(1), { approving: true });
    expect(screen.getByRole("button", { name: "Sending…" })).toBeDisabled();
  });

  it("splits into Send 1 of 3 | Send all, short form 1 of 3", () => {
    show(transactions(2), {
      onApproveAll: vi.fn(),
      batchProgress: { current: 1, total: 3 },
    });
    const one = screen.getByRole("button", { name: "Send 1 of 3" });
    expect(within(one).getByText("1 of 3")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(screen.getByRole("button", { name: "Send all" })).toBeEnabled();
  });

  it("names the checks in full and shows the short form when narrow", () => {
    show(transactions(1));
    const checks = screen.getByRole("button", {
      name: "Simulation passed · No guard coverage",
    });
    expect(checks).toHaveAttribute(
      "title",
      "Simulation passed · No guard coverage",
    );
    expect(checks.className).toMatch(/\bwhitespace-nowrap\b/);
    expect(within(checks).getByText("Passed")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(within(checks).getByText("No guard")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });
});
