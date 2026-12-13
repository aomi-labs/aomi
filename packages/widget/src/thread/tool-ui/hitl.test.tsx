import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import type { Action, CommitView } from "@aomi-labs/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtimeState = vi.hoisted(() => ({
  events: [] as Action[],
  pendingActions: [] as Action[],
  respondToAction: vi.fn(async () => undefined),
  rejectAction: vi.fn(async () => undefined),
  approveCommit: vi.fn(async () => undefined),
  rejectCommit: vi.fn(async () => undefined),
  refreshCommit: vi.fn(async () => undefined),
  setActivityOpen: vi.fn(),
  authority: true,
}));

vi.mock("@aomi-labs/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/react")>()),
  useOptionalAomiRuntime: () => ({
    events: runtimeState.events,
    pendingActions: runtimeState.pendingActions,
    respondToAction: runtimeState.respondToAction,
    rejectAction: runtimeState.rejectAction,
    commitController: {
      approve: runtimeState.approveCommit,
      reject: runtimeState.rejectCommit,
      refresh: runtimeState.refreshCommit,
    },
  }),
}));

vi.mock("@/commit/approval-authority", () => ({
  useApprovalAuthority: () => runtimeState.authority,
}));

vi.mock("@/commit/sign-href", () => ({
  useSignUrl: (id?: string) => (id ? `https://app.aomi.labs/sign/${id}` : undefined),
}));

vi.mock("@/sidebar/activity/activity-panel-context", () => ({
  useActivityPanel: () => ({
    open: false,
    setOpen: runtimeState.setActivityOpen,
    setWorthShowing: vi.fn(),
  }),
}));

import { PromotedToolParts, resolvePromotedToolParts } from "./registry";
import { OptionListCard } from "./option-list";
import { ElicitationFormCard } from "./elicitation-form";
import { InlineCommitCard } from "./inline-commit-card";

afterEach(cleanup);
beforeEach(() => {
  runtimeState.events = [];
  runtimeState.pendingActions = [];
  runtimeState.respondToAction.mockClear();
  runtimeState.rejectAction.mockClear();
  runtimeState.approveCommit.mockClear();
  runtimeState.rejectCommit.mockClear();
  runtimeState.refreshCommit.mockClear();
  runtimeState.setActivityOpen.mockClear();
  runtimeState.authority = true;
});

function pendingOptionAction(callId: string): Action {
  return {
    type: "action",
    event_id: "evt-1",
    sequence: 1,
    turn_id: "turn-1",
    occurred_at: "2026-12-13T00:00:00Z",
    id: "act-opt-1",
    revision: 1,
    state: "pending",
    created_at: 1700000000,
    expires_at: 1700003600,
    request: {
      type: "user_input",
      call_id: callId,
      kind: "options",
      prompt: "Which execution strategy?",
      multi_select: false,
      options: [
        { id: "best_price", label: "Best price", badge: "Recommended" },
        { id: "fastest", label: "Fastest execution" },
      ],
    },
  };
}

describe("Phase 2 HITL Tool UIs & InlineCommitCard", () => {
  it("submits single-select OptionList via durable respondToAction and locks into a receipt", async () => {
    const action = pendingOptionAction("call-opt-1");
    runtimeState.pendingActions = [action];

    const part: ToolCallMessagePart = {
      type: "tool-call",
      toolCallId: "call-opt-1",
      toolName: "ask_options",
      args: {},
      argsText: "{}",
      result: {
        call_id: "call-opt-1",
        kind: "options",
        prompt: "Which execution strategy?",
        options: [
          {
            id: "best_price",
            label: "Best price",
            description: "Optimize across venues",
            badge: "Recommended",
          },
          { id: "fastest", label: "Fastest execution" },
        ],
      },
    };

    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);
    expect(promoted[0].tier).toBe("1b-hitl");

    render(<PromotedToolParts parts={promoted} />);
    fireEvent.click(screen.getByRole("button", { name: /Best price/ }));

    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-opt-1", {
        status: "user_input",
        value: { selected: "best_price" },
      }),
    );

    // Collapses to locked immutable receipt (no live option buttons left).
    expect(screen.getByText("Best price")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Fastest/ })).toBeNull();
  });

  it("renders a locked historical receipt across reloads from durable Action events", () => {
    runtimeState.events = [
      {
        ...pendingOptionAction("call-opt-reloaded"),
        state: "completed",
        result: { status: "user_input", value: { selected: "fastest" } },
      },
    ];

    const part: ToolCallMessagePart = {
      type: "tool-call",
      toolCallId: "call-opt-reloaded",
      toolName: "ask_options",
      args: {},
      argsText: "{}",
      result: {
        call_id: "call-opt-reloaded",
        kind: "options",
        prompt: "Which execution strategy?",
        options: [
          { id: "best_price", label: "Best price" },
          { id: "fastest", label: "Fastest execution" },
        ],
      },
    };

    render(<PromotedToolParts parts={resolvePromotedToolParts([part])} />);
    expect(screen.getByText("Fastest execution")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("validates required fields and submits ElicitationForm via durable respondToAction", async () => {
    const action: Action = {
      type: "action",
      event_id: "evt-2",
      sequence: 2,
      turn_id: "turn-1",
      occurred_at: "2026-12-13T00:00:00Z",
      id: "act-form-1",
      revision: 1,
      state: "pending",
      created_at: 1700000000,
      expires_at: 1700003600,
      request: {
        type: "user_input",
        call_id: "call-form-1",
        kind: "form",
        title: "Configure your transaction",
        fields: [
          {
            name: "network",
            label: "Network",
            field_type: "radio",
            required: true,
            default_value: "base",
            options: [
              { id: "base", label: "Base" },
              { id: "ethereum", label: "Ethereum" },
            ],
          },
          {
            name: "amount",
            label: "Amount (USDC)",
            field_type: "number",
            required: true,
          },
        ],
      },
    };
    runtimeState.pendingActions = [action];

    const part: ToolCallMessagePart = {
      type: "tool-call",
      toolCallId: "call-form-1",
      toolName: "elicit_input",
      args: {},
      argsText: "{}",
      result: {
        call_id: "call-form-1",
        kind: "form",
        title: "Configure your transaction",
        fields: action.request.type === "user_input" && action.request.kind === "form"
          ? action.request.fields
          : [],
      },
    };

    render(<PromotedToolParts parts={resolvePromotedToolParts([part])} />);

    // Submitting with empty required Amount shows inline validation error.
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Amount (USDC) is required.",
    );
    expect(runtimeState.respondToAction).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Amount \(USDC\)/), {
      target: { value: "1000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-form-1", {
        status: "user_input",
        value: { network: "base", amount: 1000 },
      }),
    );

    // Collapses to locked key-value receipt.
    expect(screen.getByText("Base")).toBeVisible();
    expect(screen.getByText("1000")).toBeVisible();
  });

  it("delegates parked InlineCommitCard approval strictly to commitController with version & digest", async () => {
    const commit = {
      commit_id: "commit-1",
      version: 3,
      state: "awaiting_approval",
      review: {
        revision: 3,
        digest: "sha256:abc123",
      },
      account_change: {
        delegate: "0x1234567890abcdef1234567890abcdef12345678",
      },
    } as unknown as CommitView;

    render(<InlineCommitCard commit={commit} />);
    expect(screen.getByText(/EIP-7702/)).toBeVisible();

    fireEvent.click(
      screen.getByRole("button", { name: "Approve transaction" }),
    );
    await waitFor(() =>
      expect(runtimeState.approveCommit).toHaveBeenCalledWith("commit-1", {
        expectedVersion: 3,
        expectedReviewDigest: "sha256:abc123",
      }),
    );
    expect(runtimeState.respondToAction).not.toHaveBeenCalled();
  });

  it("opens Activity panel for needs_signature commits instead of bypassing wallet execution", () => {
    const commit = {
      commit_id: "commit-2",
      version: 1,
      state: "needs_signature",
    } as unknown as CommitView;

    render(<InlineCommitCard commit={commit} />);
    fireEvent.click(screen.getByRole("button", { name: /Review & sign/i }));
    expect(runtimeState.setActivityOpen).toHaveBeenCalledWith(true);
  });

  it("disables unbound OptionList controls and refuses to fake a receipt without a live action or fallback", async () => {
    const part: ToolCallMessagePart = {
      type: "tool-call",
      toolCallId: "call-opt-unbound",
      toolName: "ask_options",
      args: {},
      argsText: "{}",
      result: {
        call_id: "call-opt-unbound",
        kind: "options",
        prompt: "Pick route",
        multi_select: true,
        options: [
          { id: "best_price", label: "Best price" },
          { id: "fastest", label: "Fastest" },
        ],
      },
    };

    const promoted = resolvePromotedToolParts([part]);
    const { container, rerender } = render(<PromotedToolParts parts={promoted} />);

    const card = container.querySelector('[data-tool-ui="ask_options"]');
    expect(card?.getAttribute("data-action-bound")).toBe("false");
    const bestBtn = screen.getByRole("button", { name: /Best price/ });
    const dismissBtn = screen.getByRole("button", { name: "Dismiss" });
    const continueBtn = screen.getByRole("button", { name: /Continue/ });
    expect(bestBtn).toBeDisabled();
    expect(dismissBtn).toBeDisabled();
    expect(continueBtn).toBeDisabled();

    fireEvent.click(bestBtn);
    fireEvent.click(dismissBtn);
    expect(runtimeState.respondToAction).not.toHaveBeenCalled();
    expect(runtimeState.rejectAction).not.toHaveBeenCalled();
    expect(container.querySelector("[data-receipt-state]")).toBeNull();

    // Once the matching pending action arrives, controls unlock and submit normally.
    runtimeState.pendingActions = [
      {
        ...pendingOptionAction("call-opt-unbound"),
        request: {
          type: "user_input",
          call_id: "call-opt-unbound",
          kind: "options",
          prompt: "Pick route",
          multi_select: true,
          options: [
            { id: "best_price", label: "Best price" },
            { id: "fastest", label: "Fastest" },
          ],
        },
      },
    ];
    rerender(<PromotedToolParts parts={promoted} />);

    expect(screen.getByRole("button", { name: /Best price/ })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Dismiss" })).not.toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Best price/ }));
    fireEvent.click(screen.getByRole("button", { name: /Continue \(1\)/ }));

    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-opt-1", {
        status: "user_input",
        value: { selected: ["best_price"] },
      }),
    );
  });

  it("allows OptionListCard with explicit test fallbacks even without a runtime action", async () => {
    const onSubmitFallback = vi.fn();
    const part: ToolCallMessagePart = {
      type: "tool-call",
      toolCallId: "call-opt-fallback",
      toolName: "ask_options",
      args: {},
      argsText: "{}",
    };

    render(
      <OptionListCard
        part={part}
        data={{
          callId: "call-opt-fallback",
          prompt: "Pick route",
          multiSelect: false,
          options: [{ id: "best_price", label: "Best price" }],
        }}
        onSubmitFallback={onSubmitFallback}
      />,
    );

    expect(screen.getByRole("button", { name: "Dismiss" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Best price/ }));
    await waitFor(() =>
      expect(onSubmitFallback).toHaveBeenCalledWith({ selected: "best_price" }),
    );
  });

  it("disables unbound ElicitationForm controls, guards submit/cancel, and preserves server receipts", async () => {
    const part: ToolCallMessagePart = {
      type: "tool-call",
      toolCallId: "call-form-unbound",
      toolName: "elicit_input",
      args: {},
      argsText: "{}",
      result: {
        call_id: "call-form-unbound",
        kind: "form",
        title: "Configure swap",
        fields: [
          {
            name: "network",
            label: "Network",
            field_type: "select",
            required: true,
            default_value: "base",
            options: [{ id: "base", label: "Base" }],
          },
          {
            name: "amount",
            label: "Amount",
            field_type: "number",
            required: true,
            default_value: 100,
          },
          {
            name: "dry_run",
            label: "Dry run",
            field_type: "boolean",
            required: false,
          },
        ],
      },
    };

    const promoted = resolvePromotedToolParts([part]);
    const { container, rerender } = render(<PromotedToolParts parts={promoted} />);

    const form = container.querySelector("form[data-tool-ui='elicit_input']");
    expect(form?.getAttribute("data-action-bound")).toBe("false");
    expect(screen.getByLabelText(/Network/)).toBeDisabled();
    expect(screen.getByLabelText(/Amount/)).toBeDisabled();
    expect(screen.getByLabelText(/Dry run/)).toBeDisabled();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();

    // Even direct programmatic form submission must not fabricate a local receipt.
    fireEvent.submit(form!);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(runtimeState.respondToAction).not.toHaveBeenCalled();
    expect(runtimeState.rejectAction).not.toHaveBeenCalled();
    expect(container.querySelector("[data-receipt-state]")).toBeNull();

    // Server receipt renders once the completed action arrives from replay/events.
    runtimeState.events = [
      {
        type: "action",
        event_id: "evt-form-done",
        sequence: 5,
        turn_id: "turn-1",
        occurred_at: "2026-12-13T00:00:00Z",
        id: "act-form-done",
        revision: 2,
        state: "completed",
        created_at: 1700000000,
        expires_at: 1700003600,
        request: {
          type: "user_input",
          call_id: "call-form-unbound",
          kind: "form",
          title: "Configure swap",
          fields: [
            {
              name: "network",
              label: "Network",
              field_type: "select",
              required: true,
              options: [{ id: "base", label: "Base" }],
            },
            {
              name: "amount",
              label: "Amount",
              field_type: "number",
              required: true,
            },
            {
              name: "dry_run",
              label: "Dry run",
              field_type: "boolean",
              required: false,
            },
          ],
        },
        result: {
          status: "user_input",
          value: { network: "base", amount: 250, dry_run: true },
        },
      },
    ];
    rerender(<PromotedToolParts parts={promoted} />);

    expect(
      container.querySelector('[data-receipt-state="completed"]'),
    ).not.toBeNull();
    expect(screen.getByText("Base")).toBeVisible();
    expect(screen.getByText("250")).toBeVisible();
    expect(screen.getByText("Yes")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("allows ElicitationFormCard with explicit test fallback when unbound", async () => {
    const onSubmitFallback = vi.fn();
    const part: ToolCallMessagePart = {
      type: "tool-call",
      toolCallId: "call-form-fallback",
      toolName: "elicit_input",
      args: {},
      argsText: "{}",
    };

    render(
      <ElicitationFormCard
        part={part}
        data={{
          callId: "call-form-fallback",
          title: "Configure swap",
          submitLabel: "Save",
          fields: [
            {
              name: "amount",
              label: "Amount",
              field_type: "number",
              required: true,
              default_value: 50,
            },
          ],
        }}
        onSubmitFallback={onSubmitFallback}
      />,
    );

    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(onSubmitFallback).toHaveBeenCalledWith({ amount: 50 }),
    );
  });

  it("prioritizes part.toolCallId over literal tool-name fallback call_id in both ask_options and elicit_input", async () => {
    const liveCallId = "call_bc50935e7a174b3a83e56e6153bdb471";
    runtimeState.pendingActions = [pendingOptionAction(liveCallId)];

    const optPart: ToolCallMessagePart = {
      type: "tool-call",
      toolCallId: liveCallId,
      toolName: "ask_options",
      args: {},
      argsText: "{}",
      result: {
        call_id: "ask_options",
        kind: "options",
        prompt: "Which execution strategy?",
        options: [
          { id: "best_price", label: "Best price" },
          { id: "fastest", label: "Fastest execution" },
        ],
      },
    };

    const { container } = render(
      <PromotedToolParts parts={resolvePromotedToolParts([optPart])} />,
    );
    expect(
      container.querySelector('[data-tool-ui="ask_options"]')?.getAttribute("data-action-bound"),
    ).toBe("true");
    const bestBtn = screen.getByRole("button", { name: /Best price/ });
    expect(bestBtn).not.toBeDisabled();
    fireEvent.click(bestBtn);
    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-opt-1", {
        status: "user_input",
        value: { selected: "best_price" },
      }),
    );

    cleanup();
    runtimeState.respondToAction.mockClear();

    const formCallId = "call_form_real_999";
    runtimeState.pendingActions = [
      {
        type: "action",
        event_id: "evt-form-live",
        sequence: 3,
        turn_id: "turn-2",
        occurred_at: "2026-12-13T00:00:00Z",
        id: "act-form-live",
        revision: 1,
        state: "pending",
        created_at: 1700000000,
        expires_at: 1700003600,
        request: {
          type: "user_input",
          call_id: formCallId,
          kind: "form",
          title: "Swap params",
          fields: [
            {
              name: "amount",
              label: "Amount",
              field_type: "number",
              required: true,
              default_value: 25,
            },
          ],
        },
      },
    ];

    const formPart: ToolCallMessagePart = {
      type: "tool-call",
      toolCallId: formCallId,
      toolName: "elicit_input",
      args: {},
      argsText: "{}",
      result: {
        call_id: "elicit_input",
        kind: "form",
        title: "Swap params",
        fields: [
          {
            name: "amount",
            label: "Amount",
            field_type: "number",
            required: true,
            default_value: 25,
          },
        ],
      },
    };

    const formRendered = render(
      <PromotedToolParts parts={resolvePromotedToolParts([formPart])} />,
    );
    expect(
      formRendered.container
        .querySelector('form[data-tool-ui="elicit_input"]')
        ?.getAttribute("data-action-bound"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-form-live", {
        status: "user_input",
        value: { amount: 25 },
      }),
    );
  });

  it("matches historical non-placeholder nested call_id when part.toolCallId differs, and ignores literal placeholder ids", () => {
    runtimeState.events = [
      {
        ...pendingOptionAction("call_historical_777"),
        state: "completed",
        result: { status: "user_input", value: { selected: "fastest" } },
      },
    ];

    const historicalPart: ToolCallMessagePart = {
      type: "tool-call",
      toolCallId: "synthetic-replay-id",
      toolName: "ask_options",
      args: {},
      argsText: "{}",
      result: {
        call_id: "call_historical_777",
        kind: "options",
        prompt: "Which execution strategy?",
        options: [
          { id: "best_price", label: "Best price" },
          { id: "fastest", label: "Fastest execution" },
        ],
      },
    };

    render(
      <PromotedToolParts parts={resolvePromotedToolParts([historicalPart])} />,
    );
    expect(screen.getByText("Fastest execution")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
