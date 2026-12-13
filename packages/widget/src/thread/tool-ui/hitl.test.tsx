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
  UserInputRequest,
} from "@aomi-labs/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtimeState = vi.hoisted(() => ({
  events: [] as Action[],
  actionAttempts: new Map(),
  respondToAction: vi.fn(async () => undefined),
  rejectAction: vi.fn(async () => undefined),
}));

vi.mock("@aomi-labs/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/react")>()),
  useOptionalAomiRuntime: () => runtimeState,
}));

import { PromotedToolParts, resolvePromotedToolParts } from "./registry";

afterEach(cleanup);
beforeEach(() => {
  runtimeState.events = [];
  runtimeState.actionAttempts.clear();
  vi.clearAllMocks();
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

describe("Durable user input", () => {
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
      runtimeState.events = [pending(request)];
      const part = {
        ...toolPart(request),
        toolName: "ask_user",
        result: { ...request, call_id: "ask_user" },
      };
      const parts = resolvePromotedToolParts([part]);
      const view = render(<PromotedToolParts parts={parts} />);
      fireEvent.click(
        screen.getByRole(field_type === "select" ? "button" : "checkbox", {
          name: "Base",
        }),
      );
      if (field_type === "multi_select") {
        fireEvent.click(screen.getByRole("checkbox", { name: "Arbitrum" }));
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
    runtimeState.events = [pending(request)];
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
    runtimeState.events = [pending(request)];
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

  it("binds by turn and wire ID only and waits for the server to confirm a receipt", async () => {
    const part = toolPart(
      { ...options, call_id: "ask_options", prompt: "Stale" },
      options.call_id,
    );
    const card = () => (
      <PromotedToolParts parts={resolvePromotedToolParts([part], "turn-1")} />
    );
    runtimeState.events = [
      { ...pending(options), id: "other", turn_id: "turn-2" },
      pending({ ...options, call_id: "ask_options" }),
    ];
    const view = render(card());
    expect(screen.queryByRole("button")).toBeNull();

    runtimeState.events.push(pending(options));
    view.rerender(card());
    expect(screen.getByText(options.prompt)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Best price/ }));
    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-1", {
        status: "user_input",
        value: { selected: "best_price" },
      }),
    );
    expect(view.container.querySelector("[data-receipt-state]")).toBeNull();

    runtimeState.events = [
      {
        ...pending(options),
        state: "completed",
        revision: 2,
        result: { status: "user_input", value: { selected: "fastest" } },
      },
    ];
    view.rerender(card());
    expect(screen.getByText("Fastest execution")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("replays legacy choices using nested IDs only for synthetic inline parts", () => {
    runtimeState.events = [
      {
        ...pending(options),
        state: "completed",
        result: { status: "user_input", value: "fastest" },
      },
    ];
    render(
      <PromotedToolParts
        parts={resolvePromotedToolParts([
          toolPart(options, "inline:evt-1"),
          toolPart(options, "other-call"),
        ])}
      />,
    );
    expect(screen.getByText("Fastest execution")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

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
    runtimeState.events = [pending(request)];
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
  });

  it("submits mixed data using the action schema with no tool result", async () => {
    runtimeState.events = [pending(formRequest)];
    const parts = resolvePromotedToolParts([
      { ...toolPart(formRequest), result: undefined },
    ]);
    render(<PromotedToolParts parts={parts} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Dry run" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-1", {
        status: "user_input",
        value: { network: "base", amount: 100, dry_run: true },
      }),
    );
  });

  it("uses the SDK attempt state and renders rejection after a retry", async () => {
    runtimeState.events = [pending(options)];
    runtimeState.actionAttempts.set("act-1", { state: "responding" });
    const card = () => (
      <PromotedToolParts
        parts={resolvePromotedToolParts([toolPart(options)])}
      />
    );
    const view = render(card());
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toBeDisabled();
    expect(screen.getByRole("button", { name: /Best price/ })).toBeDisabled();
    runtimeState.actionAttempts.clear();
    runtimeState.rejectAction.mockRejectedValueOnce(new Error("Please retry"));
    view.rerender(card());
    fireEvent.click(cancel);
    expect(await screen.findByRole("alert")).toHaveTextContent("Please retry");
    fireEvent.click(cancel);
    expect(runtimeState.rejectAction).toHaveBeenCalledWith(
      "act-1",
      "Cancelled by user",
    );
    runtimeState.events = [
      {
        ...pending(options),
        revision: 2,
        state: "rejected",
        result: { status: "rejected", reason: "Cancelled by user" },
      },
    ];
    view.rerender(card());
    expect(screen.getByText("Cancelled by user")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
