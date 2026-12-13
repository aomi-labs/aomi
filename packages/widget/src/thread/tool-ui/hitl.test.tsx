import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import type {
  SessionAction as Action,
  CommitView,
  UserInputRequest,
} from "@aomi-labs/client";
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
  useSignUrl: (id?: string) =>
    id ? `https://app.aomi.labs/sign/${id}` : undefined,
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
  vi.clearAllMocks();
  runtimeState.authority = true;
});

const options = {
  kind: "options",
  call_id: "call-opt-1",
  prompt: "Which execution strategy?",
  options: [
    { id: "best_price", label: "Best price", badge: "Recommended" },
    { id: "fastest", label: "Fastest execution" },
  ],
} satisfies UserInputRequest;

const formRequest = {
  kind: "form",
  call_id: "call-form-1",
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
    { name: "dry_run", label: "Dry run", field_type: "boolean" },
  ],
} satisfies UserInputRequest;

function pending(request: UserInputRequest): Action {
  return {
    type: "action",
    event_id: "evt-1",
    sequence: 1,
    turn_id: "turn-1",
    occurred_at: 1700000000,
    id: "act-1",
    revision: 1,
    state: "pending",
    created_at: 1700000000,
    expires_at: 1700003600,
    request: { type: "user_input", ...request },
  };
}

function toolPart(
  result: UserInputRequest,
  toolCallId = result.call_id,
): ToolCallMessagePart {
  return {
    type: "tool-call",
    toolCallId,
    toolName: result.kind === "options" ? "ask_options" : "elicit_input",
    args: {},
    argsText: "{}",
    result,
  };
}

describe("User input and inline approvals", () => {
  it.each(["select", "multi_select"] as const)(
    "returns the original field key for a single %s",
    async (field_type) => {
      const request = {
        ...formRequest,
        fields: [
          {
            ...formRequest.fields[0],
            field_type,
            options: [
              { id: "base", label: "Base" },
              { id: "arb", label: "Arbitrum" },
            ],
          },
        ],
      };
      runtimeState.pendingActions = [pending(request)];
      const part = {
        ...toolPart(request),
        toolName: "ask_user",
        result: { ...request, call_id: "ask_user" },
      };
      const parts = resolvePromotedToolParts([part]);
      const view = render(<PromotedToolParts parts={parts} />);
      fireEvent.click(screen.getByRole("button", { name: "Base" }));
      if (field_type === "multi_select") {
        fireEvent.click(screen.getByRole("button", { name: "Arbitrum" }));
        expect(runtimeState.respondToAction).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
      }
      const value = {
        network: field_type === "select" ? "base" : ["base", "arb"],
      };
      await waitFor(() =>
        expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-1", {
          status: "user_input",
          value,
        }),
      );
      view.unmount();
      runtimeState.pendingActions = [];
      runtimeState.events = [
        {
          ...pending(request),
          state: "completed",
          result: { status: "user_input", value },
        },
      ];
      render(<PromotedToolParts parts={parts} />);
      expect(
        screen.getByText(field_type === "select" ? "Base" : "Base, Arbitrum"),
      ).toBeVisible();
      expect(screen.queryByRole("button")).toBeNull();
    },
  );

  it("collects multiple field types in one ask_user submission", async () => {
    const request = {
      ...formRequest,
      fields: [
        {
          name: "networks",
          label: "Networks",
          field_type: "multi_select" as const,
          required: true,
          options: [{ id: "arb", label: "Arbitrum" }],
        },
        {
          name: "limit",
          label: "Limit",
          field_type: "number" as const,
          required: true,
          min: 1,
          max: 10,
        },
      ],
    };
    runtimeState.pendingActions = [pending(request)];
    render(
      <PromotedToolParts
        parts={resolvePromotedToolParts([
          { ...toolPart(request), toolName: "ask_user" },
        ])}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Networks is required");
    fireEvent.click(screen.getByRole("checkbox", { name: "Arbitrum" }));
    fireEvent.change(screen.getByRole("spinbutton"), {
      target: { value: "5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-1", {
        status: "user_input",
        value: { networks: ["arb"], limit: 5 },
      }),
    );
    expect(screen.getByText("Arbitrum")).toBeVisible();
  });

  it("keeps a bounded number slider in sync with exact entry", async () => {
    const request = {
      ...formRequest,
      fields: [
        {
          name: "weight",
          label: "Allocation",
          field_type: "number" as const,
          min: 0,
          max: 100,
          required: true,
        },
      ],
    };
    runtimeState.pendingActions = [pending(request)];
    render(
      <PromotedToolParts
        parts={resolvePromotedToolParts([
          { ...toolPart(request), toolName: "ask_user" },
        ])}
      />,
    );
    fireEvent.change(screen.getByRole("slider"), { target: { value: "42.5" } });
    expect(screen.getByRole("spinbutton")).toHaveValue(42.5);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-1", {
        status: "user_input",
        value: { weight: 42.5 },
      }),
    );
  });

  it("uses the wire ID when ask_options returns a placeholder and locks after submission", async () => {
    runtimeState.pendingActions = [pending(options)];
    const part = toolPart(
      { ...options, call_id: "ask_options" },
      options.call_id,
    );
    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);
    expect(promoted[0].tier).toBe("1b-hitl");

    render(<PromotedToolParts parts={promoted} />);
    fireEvent.click(screen.getByRole("button", { name: /Best price/ }));

    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-1", {
        status: "user_input",
        value: { selected: "best_price" },
      }),
    );

    expect(screen.getByText("Best price")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Fastest/ })).toBeNull();
  });

  it.each([options.call_id, "synthetic-replay-id"])(
    "restores a historical receipt for %s",
    (id) => {
      runtimeState.events = [
        {
          ...pending(options),
          state: "completed",
          result: { status: "user_input", value: { selected: "fastest" } },
        },
      ];
      render(
        <PromotedToolParts
          parts={resolvePromotedToolParts([toolPart(options, id)])}
        />,
      );
      expect(screen.getByText("Fastest execution")).toBeVisible();
      expect(screen.queryByRole("button")).toBeNull();
    },
  );

  it("validates required fields and submits ElicitationForm via durable respondToAction", async () => {
    const request: UserInputRequest = {
      ...formRequest,
      fields: [
        {
          ...formRequest.fields[0],
          field_type: "radio",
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
    };
    runtimeState.pendingActions = [pending(request)];
    const part = toolPart(
      { ...request, call_id: "elicit_input" },
      request.call_id,
    );
    render(<PromotedToolParts parts={resolvePromotedToolParts([part])} />);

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
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-1", {
        status: "user_input",
        value: { network: "base", amount: 1000 },
      }),
    );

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
    const request = { ...options, multi_select: true };
    const part = toolPart(request);
    const promoted = resolvePromotedToolParts([part]);
    const { container, rerender } = render(
      <PromotedToolParts parts={promoted} />,
    );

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

    runtimeState.pendingActions = [pending(request)];
    rerender(<PromotedToolParts parts={promoted} />);

    expect(
      screen.getByRole("button", { name: /Best price/ }),
    ).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Dismiss" })).not.toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Best price/ }));
    fireEvent.click(screen.getByRole("button", { name: /Continue \(1\)/ }));

    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-1", {
        status: "user_input",
        value: { selected: ["best_price"] },
      }),
    );
  });

  it("allows OptionListCard with explicit test fallbacks even without a runtime action", async () => {
    const onSubmitFallback = vi.fn();
    render(
      <OptionListCard
        part={toolPart(options)}
        data={{
          callId: options.call_id,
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
    const part = toolPart(formRequest);
    const promoted = resolvePromotedToolParts([part]);
    const { container, rerender } = render(
      <PromotedToolParts parts={promoted} />,
    );

    const form = container.querySelector("form[data-tool-ui='elicit_input']");
    expect(form?.getAttribute("data-action-bound")).toBe("false");
    expect(screen.getByLabelText(/Network/)).toBeDisabled();
    expect(screen.getByLabelText(/Amount/)).toBeDisabled();
    expect(screen.getByLabelText(/Dry run/)).toBeDisabled();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();

    fireEvent.submit(form!);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(runtimeState.respondToAction).not.toHaveBeenCalled();
    expect(runtimeState.rejectAction).not.toHaveBeenCalled();
    expect(container.querySelector("[data-receipt-state]")).toBeNull();

    runtimeState.events = [
      {
        ...pending(formRequest),
        revision: 2,
        state: "completed",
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
    render(
      <ElicitationFormCard
        part={toolPart(formRequest)}
        data={{
          callId: formRequest.call_id,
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

  it("ignores placeholder IDs and only locks after successful cancellation", async () => {
    const placeholder = { ...options, call_id: "ask_options" };
    runtimeState.pendingActions = [pending(placeholder)];
    const parts = resolvePromotedToolParts([
      toolPart(placeholder, options.call_id),
    ]);
    const { rerender } = render(<PromotedToolParts parts={parts} />);
    const dismiss = screen.getByRole("button", { name: "Dismiss" });
    expect(dismiss).toBeDisabled();

    runtimeState.pendingActions = [pending(options)];
    runtimeState.rejectAction.mockRejectedValueOnce(new Error("Please retry"));
    rerender(<PromotedToolParts parts={parts} />);
    fireEvent.click(dismiss);
    expect(await screen.findByRole("alert")).toHaveTextContent("Please retry");
    fireEvent.click(dismiss);
    expect(await screen.findByText("Cancelled")).toBeVisible();
    expect(runtimeState.rejectAction).toHaveBeenCalledWith(
      "act-1",
      "Cancelled by user",
    );
  });
});
