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
  currentThreadId: "a",
  pendingActions: [] as Action[],
  actionAttempts: new Map(),
  respondToAction: vi.fn(async () => undefined),
  rejectAction: vi.fn(async () => undefined),
}));

const searchTokens = vi.hoisted(() => vi.fn());
vi.mock("@/account/transport", () => ({
  useAomi: () => ({ raw: { searchTokens } }),
}));

vi.mock("@aomi-labs/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/react")>()),
  useOptionalAomiRuntime: () => runtimeState,
}));

vi.mock("@/composer/capability-composer/catalog", () => ({
  useCapabilityCatalog: () => [
    {
      kind: "wallet",
      key: "wallet:w_1",
      id: "w_1",
      walletIds: ["w_1", "w_2"],
      label: "Rabby",
      Icon: () => <span data-testid="wallet" />,
    },
    {
      kind: "package",
      id: "aomi/aave",
      key: "package:aomi/aave",
      label: "Aave",
      Icon: () => <span data-testid="package" />,
    },
    {
      kind: "chain",
      id: "eip155:8453",
      key: "chain:eip155:8453",
      label: "Base",
      Icon: () => <span data-testid="network" />,
    },
  ],
}));
vi.mock("@/portfolio/portfolio-context", () => ({
  useOptionalPortfolio: () => ({
    positions: [],
    tokens: [
      {
        symbol: "USDC",
        name: "USD Coin",
        icon: "token:usdc",
        amount: 25,
        rows: [
          {
            token: {
              chain: "eip155:8453",
              address: "0xabababababababababababababababababababab",
            },
          },
        ],
      },
    ],
  }),
}));
import { LazyMotion, domMax } from "motion/react";
import { QuestionDock } from "./question-dock";
import { questionStep, splitShares } from "./model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  runtimeState.pendingActions = [];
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

const panel = () => (
  <LazyMotion features={domMax}>
    <QuestionDock />
  </LazyMotion>
);
function open(request: UserInputRequest) {
  runtimeState.pendingActions = [pending(request)];
  return render(panel());
}
function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}
function reply(value: unknown) {
  expect(runtimeState.respondToAction).toHaveBeenCalledWith("act-1", {
    status: "user_input",
    value,
  });
}

describe("Composer questions", () => {
  it("resolves bare and typed tickers through the registry and keeps wallet and answer IDs", async () => {
    searchTokens.mockResolvedValue({
      results: [
        {
          symbol: "SOL",
          name: "Solana",
          icon: "token:sol-r123",
          deployments: [{ chain: "solana:mainnet", address: "native" }],
        },
        {
          symbol: "SOLV",
          name: "Solv",
          icon: "token:solv",
          deployments: [{ chain: "eip155:1", address: "native" }],
        },
      ],
    });
    const { container } = open({
      ...options,
      options: [
        { id: "sol", label: "SOL" },
        { id: "token:SOL", label: "Solana coin" },
        { id: "wallet:w_2", label: "Second account" },
        { id: "other", label: "Other" },
      ],
    });
    await waitFor(() =>
      expect(
        container.querySelectorAll(
          '[data-token-mark="/api/tokens/sol-r123/icon"]',
        ),
      ).toHaveLength(2),
    );
    expect(searchTokens).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("wallet")).toBeInTheDocument();
    click("SOL");
    click("Continue");
    reply({ selected: "sol" });
  });
  it("uses the chain and case-sensitive mint for a deployment, never the ticker alone", async () => {
    const mint = "So11111111111111111111111111111111111111112";
    searchTokens.mockResolvedValue({
      results: [
        {
          symbol: "WSOL",
          name: "Wrapped SOL",
          icon: "token:sol-r987",
          deployments: [{ chain: "solana:mainnet", address: mint }],
        },
      ],
    });
    const exact = "token:solana:mainnet/" + mint;
    const { container } = open({
      ...options,
      options: [
        { id: exact, label: "WSOL on Solana" },
        {
          id: "token:solana:mainnet/" + mint.toLowerCase(),
          label: "WSOL (another mint)",
        },
      ],
    });
    await waitFor(() =>
      expect(
        container.querySelectorAll(
          '[data-token-mark="/api/tokens/sol-r987/icon"]',
        ),
      ).toHaveLength(1),
    );
    expect(
      screen
        .getByRole("button", { name: "WSOL (another mint) Solana" })
        .querySelector('[data-token-mark="generic"]'),
    ).toBeTruthy();
    click(/WSOL on Solana/);
    click("Continue");
    reply({ selected: exact });
  });
  it("fades only scrollable edges and keeps the submit button outside the list", () => {
    const { container } = open({
      ...options,
      options: Array.from({ length: 10 }, (_, i) => ({
        id: String(i),
        label: "Choice " + i,
      })),
    });
    const list = container.querySelector("fieldset")!;
    expect(
      list.contains(screen.getByRole("button", { name: "Continue" })),
    ).toBe(false);
    Object.defineProperties(list, {
      scrollHeight: { value: 540 },
      clientHeight: { value: 200 },
    });
    for (const [scrollTop, top, bottom] of [
      [0, 0, 36],
      [170, 36, 36],
      [340, 36, 0],
    ]) {
      list.scrollTop = scrollTop;
      fireEvent.scroll(list);
      expect(list.style.maskImage).toContain(
        `black ${top}px, black calc(100% - ${bottom}px)`,
      );
    }
  });
  it("shares the parent mark across markets but returns the selected market ID", () => {
    open({
      ...options,
      options: [
        { id: "package:aomi/aave/v3", label: "V3" },
        { id: "package:aomi/aave/v4", label: "V4" },
        { id: "package:aomi/aave-other", label: "Different package" },
      ],
    });
    expect(screen.getAllByTestId("package")).toHaveLength(2);
    click("V4");
    click("Continue");
    reply({ selected: "package:aomi/aave/v4" });
  });
  it("uses catalog marks and exact deployment metadata without rewriting option IDs", () => {
    open({
      ...options,
      multi_select: true,
      options: [
        { id: "aave", label: "Aave" },
        { id: "chain:eip155:8453", label: "Base" },
        {
          id: "token:eip155:8453/0xABABABABABABABABABABABABABABABABABABABAB",
          label: "USD Coin",
        },
        { id: "other", label: "Other" },
      ],
    });
    expect(screen.getByTestId("package")).toBeInTheDocument();
    expect(screen.getByTestId("network")).toBeInTheDocument();
    expect(screen.getByText("25 USDC")).toBeInTheDocument();
    click(/USD Coin/);
    click("Other");
    click("Continue");
    reply({
      selected: [
        "token:eip155:8453/0xABABABABABABABABABABABABABABABABABABABAB",
        "other",
      ],
    });
  });
  it.each(["select", "multi_select"] as const)(
    "keeps the original %s key until explicit submission",
    (field_type) => {
      open({
        ...formRequest,
        fields: [
          {
            name: "route",
            label: "Route",
            field_type,
            required: true,
            options: options.options,
          },
        ],
      });
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
      click(/Best price/);
      click("Fastest execution");
      expect(runtimeState.respondToAction).not.toHaveBeenCalled();
      click("Continue");
      reply({
        route: field_type === "select" ? "fastest" : ["best_price", "fastest"],
      });
      expect(screen.getByText("Sending…").closest("button")).toBeDisabled();
    },
  );
  it("keeps a legacy selection while folded and resets it on a thread change", () => {
    const view = open(options);
    click(/Best price/);
    click(options.prompt);
    expect(screen.getByText(options.prompt).closest("button")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    click(options.prompt);
    expect(screen.getByRole("button", { name: /Best price/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    runtimeState.currentThreadId = "b";
    view.rerender(panel());
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    click("Fastest execution");
    click("Continue");
    reply({ selected: "fastest" });
  });
  it("preserves drafts on back, returns false and zero, and leaves suggestions editable", () => {
    open({
      ...formRequest,
      fields: [
        ...formRequest.fields,
        {
          name: "dry",
          label: "Dry run?",
          field_type: "boolean",
          required: true,
        },
        {
          name: "memo",
          label: "Notes",
          field_type: "text",
          options: [{ id: "urgent", label: "Urgent" }],
        },
      ],
    });
    click("Next");
    fireEvent.change(screen.getByRole("spinbutton"), {
      target: { value: "0" },
    });
    click("Next");
    click("No");
    click("Previous question");
    expect(screen.getByRole("spinbutton")).toHaveValue(0);
    click("Next");
    click("Next");
    click("Urgent");
    const textarea = screen.getByRole("textbox");
    expect(textarea).toHaveValue("Urgent");
    fireEvent.change(textarea, { target: { value: "Urgent today" } });
    click("Continue");
    reply({ network: "base", amount: 0, dry: false, memo: "Urgent today" });
  });
  it("keeps bounded number controls synchronized", () => {
    open({
      ...formRequest,
      fields: [{ ...formRequest.fields[1], min: 0, max: 100 }],
    });
    fireEvent.change(screen.getByRole("slider"), { target: { value: "42.5" } });
    expect(screen.getByRole("spinbutton")).toHaveValue(42.5);
    fireEvent.change(screen.getByRole("spinbutton"), {
      target: { value: "101" },
    });
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });
  it("requires explicit values and preserves exact token units with a two-way split", () => {
    const quantity = {
      token: "ETH",
      decimals: 18,
      max: "1.000000000000000001",
    };
    open({
      ...formRequest,
      fields: [
        {
          name: "size",
          label: "Size",
          field_type: "amount",
          quantity,
          required: true,
        },
        {
          name: "allocation",
          label: "Allocation",
          field_type: "split",
          quantity,
          options: options.options,
          required: true,
        },
      ],
    });
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "1.000000000000000002" },
    });
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    click("Max");
    click("Next");
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    click("50 / 50");
    expect(splitShares(quantity, 50)).toEqual(["0.5", "0.500000000000000001"]);
    click("Continue");
    reply({ size: quantity.max, allocation: 50 });
  });
  it("honors SDK busy state, retries a failed skip, and animates out on confirmation", async () => {
    runtimeState.actionAttempts.set("act-1", { state: "responding" });
    const view = open(options);
    expect(screen.getByText("Skip").closest("button")).toBeDisabled();
    runtimeState.actionAttempts.clear();
    view.rerender(panel());
    runtimeState.rejectAction.mockRejectedValueOnce(new Error("Please retry"));
    click("Skip");
    await screen.findByText("Please retry");
    click("Skip");
    expect(runtimeState.rejectAction).toHaveBeenCalledWith(
      "act-1",
      "Skipped by user",
    );
    runtimeState.pendingActions = [];
    view.rerender(panel());
    await waitFor(() => expect(screen.queryByText(options.prompt)).toBeNull());
  });
  it("only shows receipts for confirmed actions with matching turn and call IDs", () => {
    const action = pending(options);
    const part = toolPart(options);
    expect(questionStep(part, "turn-1", [action])).toBeNull();
    const done: Action = {
      ...action,
      state: "completed",
      revision: 2,
      result: { status: "user_input", value: { selected: "fastest" } },
    };
    expect(questionStep(part, "turn-2", [done])).toBeNull();
    expect(
      questionStep(toolPart(options, "different"), "turn-1", [done]),
    ).toBeNull();
    for (const p of [part, toolPart(options, "inline:old")])
      expect(
        questionStep(p, "turn-1", [action, done])?.display?.details,
      ).toEqual([{ label: options.prompt, value: "Fastest execution" }]);
    expect(
      questionStep(part, "turn-1", [{ ...action, state: "rejected" }])?.display
        ?.title.done,
    ).toBe("Skipped question");
  });
});
