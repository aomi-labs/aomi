import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import {
  AomiApiError,
  type SessionAction as Action,
  type UserInputRequest,
} from "@aomi-labs/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtimeState = vi.hoisted(() => ({
  currentThreadId: "a",
  pendingActions: [] as Action[],
  actionAttempts: new Map(),
  respondToAction: vi.fn(async () => undefined),
  rejectAction: vi.fn(async () => undefined),
  refreshThread: vi.fn(async () => undefined),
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
      walletAddresses: ["0x1", "0x2"],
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
    positions: [
      {
        address: "0x1",
        wallet: { name: "Rabby" },
        position: {
          chain: "eip155:1",
          legs: [
            {
              role: "held",
              asset: "0xshare",
              symbol: "SHARE",
              raw: "12345",
              decimals: 4,
              amount: 1.2345,
            },
            {
              role: "underlying",
              asset: "0xasset",
              symbol: "ASSET",
              amount: 600,
            },
          ],
        },
      },
    ],
    tokens: [
      {
        symbol: "USDC",
        name: "USD Coin",
        icon: "token:usdc",
        amount: 25,
        price: { usd: 1.001 },
        rows: [
          {
            address: "0x1",
            token: {
              amount: 10,
              usd: 10.01,
              raw: "10000001",
              decimals: 6,
              chain: "eip155:8453",
              address: "0xabababababababababababababababababababab",
            },
          },
          {
            address: "0x3",
            token: {
              amount: 15,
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
import { GuidedQuestionSlot, OnboardingContext } from "@/frame/onboarding";
import { questionStep } from "./model";
import { splitShares } from "@aomi-labs/client/viem";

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
    <QuestionDock
      composer={(r) =>
        r && (
          <>
            <input
              aria-label="Reply"
              placeholder={r.placeholder}
              value={r.value}
              onChange={(e) => r.setText(e.target.value)}
            />
            {r.canSubmit && <button onClick={r.submit}>Send</button>}
          </>
        )
      }
    />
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
    expect(screen.queryByText("25 USDC")).toBeNull();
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
  it("uses only the selected account balance and keeps deployments distinct from holdings", () => {
    const source =
      "holding:w_1/eip155:8453/0xabababababababababababababababababababab";
    open({
      ...options,
      options: [
        { id: source, label: "USDC" },
        { id: source.replace("w_1", "w_2"), label: "USDC" },
        { id: "token:USDC", label: "USDC" },
      ],
    });
    expect(screen.getByText("10 USDC")).toHaveTextContent("$10.01");
    expect(screen.getByTitle("10.000001 USDC")).toHaveTextContent(
      "Base · Rabby",
    );
    expect(screen.queryByText("25 USDC")).toBeNull();
    click(/10 USDC/);
    click("Continue");
    reply({ selected: source });
  });
  it("uses a receipt's held units, never the underlying or an aggregate", () => {
    open({
      ...options,
      options: [
        { label: "SHARE", id: "holding:w_1/eip155:1/0xshare" },
        { label: "ASSET", id: "holding:w_1/eip155:1/0xasset" },
      ],
    });
    expect(screen.getAllByText("Rabby")).toHaveLength(1);
    expect(screen.getByTitle("1.2345 SHARE")).toBeInTheDocument();
    expect(screen.queryByText(/600/)).toBeNull();
  });
  it("submits a custom reply and a selection with a note as one form", () => {
    open({
      ...formRequest,
      fields: [
        { ...formRequest.fields[0], default_value: undefined },
        formRequest.fields[1],
      ],
    });
    const write = (value: string) =>
      fireEvent.change(screen.getByLabelText("Reply"), { target: { value } });
    write("Use another network");
    click("Next");
    expect(screen.getByLabelText("Reply")).toHaveValue("");
    write("only if fees are low");
    click("Previous question");
    expect(screen.getByLabelText("Reply")).toHaveValue("Use another network");
    click("Next");
    click("Continue");
    reply({
      network: { reply: "Use another network" },
      amount: { selection: 100, reply: "only if fees are low" },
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
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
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
    click("Urgent");
    const textarea = screen.getByRole("textbox");
    expect(textarea).toHaveValue("Urgent");
    fireEvent.change(textarea, { target: { value: "Urgent today" } });
    click("Send");
    reply({ network: "base", amount: 0, dry: false, memo: "Urgent today" });
  });
  it("keeps bounded number controls synchronized", () => {
    open({
      ...formRequest,
      fields: [{ ...formRequest.fields[1], min: 0, max: 100 }],
    });
    fireEvent.change(screen.getByRole("slider"), {
      target: { value: "42.5371286" },
    });
    expect(screen.getByRole("spinbutton")).toHaveValue(42.5);
    fireEvent.change(screen.getByRole("spinbutton"), {
      target: { value: "101" },
    });
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });
  it.each(["0", "0.", "0.00000", "2", "0.125"])(
    "allows a reply with amount draft %s and includes only valid amounts",
    (value) => {
      open({
        ...formRequest,
        fields: [
          {
            name: "size",
            label: "Size",
            field_type: "amount",
            required: true,
            quantity: { token: "ETH", decimals: 18, max: "1" },
          },
        ],
      });
      click("50%");
      fireEvent.change(
        value === "0"
          ? screen.getByRole("slider")
          : screen.getByRole("textbox", { name: "Size" }),
        { target: { value } },
      );
      const valid = value === "0.125";
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByRole("textbox", { name: "Size" })).toHaveAttribute(
        "aria-invalid",
        String(value === "2"),
      );
      expect(screen.queryByRole("status") !== null).toBe(value === "2");
      expect(screen.queryByText(/\$/)).toBeNull();
      const submit = screen.getByRole("button", { name: "Continue" });
      expect(submit).toHaveProperty("disabled", !valid);
      const input = screen.getByLabelText("Reply");
      fireEvent.change(input, { target: { value: "  " } });
      expect(submit).toHaveProperty("disabled", !valid);
      fireEvent.change(input, { target: { value: "Check fees first" } });
      expect(submit).toBeEnabled();
      expect(screen.queryByText("Message only") !== null).toBe(!valid);
      click("Continue");
      reply({
        size: { reply: "Check fees first", ...(valid && { selection: value }) },
      });
    },
  );
  it("keeps partial decimals quiet, shows known USD values and explains invalid amounts in place", async () => {
    open({
      ...formRequest,
      fields: [
        {
          name: "size",
          label: "Size",
          field_type: "amount",
          required: true,
          quantity: {
            token: "token:USDC",
            decimals: 6,
            min: "0.000001",
            max: "20",
          },
        },
      ],
    });
    const input = screen.getByRole("textbox", { name: "Size" });
    const submit = screen.getByRole("button", { name: "Continue" });
    const type = (value: string) =>
      fireEvent.change(input, { target: { value } });
    for (const draft of ["0.", "0.00000", "1."]) {
      type(draft);
      expect(input).toHaveAttribute("aria-invalid", "false");
      expect(screen.queryByRole("status")).toBeNull();
      expect(submit).toBeDisabled();
    }
    type("0.000001");
    await waitFor(() => expect(screen.getByText("<$0.0001")).toBeVisible());
    type("0.0000001");
    expect(input).toHaveAccessibleDescription("Up to 6 decimals");
    expect(submit).toBeDisabled();
    expect(screen.queryByText(/\$/)).toBeNull();
    type("21");
    expect(input).toHaveAccessibleDescription("Max 20");
    expect(submit).toBeDisabled();
    click("50%");
    expect(screen.getByText("≈ $10.01")).toBeVisible();
    type("1.234567");
    expect(screen.getByText("≈ $1.24")).toBeVisible();
    click("Continue");
    reply({ size: "1.234567" });
  });
  it("snaps pointer drags to exact preset amounts while keyboard steps stay free", () => {
    open({
      ...formRequest,
      fields: [
        {
          name: "size",
          label: "Size",
          field_type: "amount",
          required: true,
          quantity: {
            token: "ETH",
            decimals: 18,
            min: "0.1",
            max: "1.000000000000000002",
          },
        },
      ],
    });
    const slider = screen.getByRole("slider");
    const input = screen.getByRole("textbox", { name: "Size" });
    const move = (value: string) =>
      fireEvent.change(slider, { target: { value } });
    // 50% of the maximum falls at step 44 on this track.
    fireEvent.pointerDown(slider);
    move("43");
    expect(input).toHaveValue("0.5000");
    expect(screen.getAllByText("50%")).toHaveLength(2);
    move("46");
    expect(input).toHaveValue("0.5140");
    move("45");
    fireEvent.pointerUp(slider);
    expect(input).toHaveValue("0.5000");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    move("45");
    expect(input).toHaveValue("0.5050");
    click("50%");
    expect(input).toHaveValue("0.5000");
    expect(input).toHaveAttribute("title", "0.500000000000000001 ETH");
    fireEvent.focus(input);
    expect(input).toHaveValue("0.500000000000000001");
    fireEvent.blur(input);
    expect(input).toHaveValue("0.5000");
    click("Continue");
    reply({ size: "0.500000000000000001" });
  });
  it("keeps the decimal width of small ETH amounts steady through snaps and Max", () => {
    open({
      ...formRequest,
      fields: [
        {
          name: "size",
          label: "Size",
          field_type: "amount",
          required: true,
          quantity: { token: "ETH", decimals: 18, max: "0.000527214599" },
        },
      ],
    });
    const slider = screen.getByRole("slider");
    const input = screen.getByRole("textbox", { name: "Size" });
    fireEvent.pointerDown(slider);
    for (const [step, shown] of [
      ["47", "0.0002477"],
      ["49", "0.0002636"],
      ["51", "0.0002636"],
      ["53", "0.0002794"],
      ["100", "0.0005272"],
    ]) {
      fireEvent.change(slider, { target: { value: step } });
      expect(input).toHaveValue(shown);
      expect(input).toHaveClass("type-amount");
    }
    fireEvent.pointerUp(slider);
    fireEvent.focus(input);
    expect(input).toHaveValue("0.000527214599");
    expect(input).toMatchObject({
      selectionStart: 0,
      selectionEnd: "0.000527214599".length,
    });
    fireEvent.change(input, { target: { value: "0.0002636072994" } });
    fireEvent.blur(input);
    expect(input).toHaveValue("0.0002636072994");
    click("Continue");
    reply({ size: "0.0002636072994" });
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
    fireEvent.change(screen.getByRole("textbox", { name: "Size" }), {
      target: { value: "1.000000000000000002" },
    });
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    click("Max");
    click("Next");
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    const splitSlider = screen.getByRole("slider");
    fireEvent.pointerDown(splitSlider);
    fireEvent.change(splitSlider, { target: { value: "49" } });
    fireEvent.pointerUp(splitSlider);
    expect(splitSlider).toHaveValue("50");
    expect(splitShares(quantity, 50)).toEqual(["0.5", "0.500000000000000001"]);
    click("Continue");
    reply({ size: quantity.max, allocation: 50 });
  });
  it("sends a typed answer from the composer, with no buttons above the input", () => {
    const zone = {
      name: "zone",
      label: "Which time zone?",
      field_type: "text",
      placeholder: "CET or New York",
      required: true,
    } as const;
    const note = {
      name: "note",
      label: "A note?",
      field_type: "text",
    } as const;
    open({ ...formRequest, fields: [zone, note] });
    for (const name of ["Next", "Continue", "Send"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.getByRole("button", { name: "Skip all" })).toBeEnabled();
    fireEvent.change(screen.getByPlaceholderText("CET or New York"), {
      target: { value: "CET" },
    });
    click("Send");
    expect(screen.getByText("A note?")).toBeInTheDocument();
    // An optional step can be passed empty.
    click("Send");
    reply({ zone: "CET" });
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

function guided(request: UserInputRequest, slot: HTMLElement | null = null) {
  const onboarding = {
    suggestions: [],
    refresh: vi.fn(),
    onAdvance: vi.fn(),
    onInvite: vi.fn(),
  };
  const tree = () => (
    <OnboardingContext.Provider value={onboarding}>
      <GuidedQuestionSlot.Provider value={slot}>
        {panel()}
      </GuidedQuestionSlot.Provider>
    </OnboardingContext.Provider>
  );
  runtimeState.pendingActions = [pending(request)];
  const view = render(tree());
  return (next: UserInputRequest) => {
    runtimeState.pendingActions = [{ ...pending(next), id: "act-2" }];
    view.rerender(tree());
  };
}

it("calls an amount's max a balance for an account and a range for a guest", () => {
  const request = {
    ...formRequest,
    fields: [
      {
        name: "size",
        label: "Size",
        field_type: "amount" as const,
        required: true,
        quantity: { token: "ETH", decimals: 18, max: "5" },
      },
    ],
  };
  open(request);
  expect(screen.getByText("5 available")).toBeInTheDocument();
  cleanup();
  guided(request);
  expect(screen.getByText("Up to 5")).toBeInTheDocument();
  expect(screen.queryByText(/available/)).toBeNull();
});

describe("Help for a guest's choice", () => {
  const choice = (...ids: string[]) => ({
    kind: "form" as const,
    call_id: "view",
    title: "Which token?",
    fields: [
      {
        name: "token",
        label: "Which PEPE do you mean?",
        field_type: "select" as const,
        required: true,
        options: ids.map((id) => ({ id, label: id })),
      },
    ],
  });
  const help = () =>
    screen.queryAllByRole("button", { name: /Help me decide/ });

  it("adds it when the agent left it out, as a typed reply without a choice", async () => {
    guided(choice("Pepe", "BasedPepe"));
    click(/^Pepe/);
    fireEvent.click(help()[0]!);
    expect(screen.getByLabelText("Reply")).toHaveValue("Help me decide");
    expect(runtimeState.respondToAction).not.toHaveBeenCalled();
    click("Continue");
    await waitFor(() => reply({ token: { reply: "Help me decide" } }));
  });

  it("sends only the choice when it follows the request for help", async () => {
    guided(choice("Pepe", "BasedPepe"));
    fireEvent.click(help()[0]!);
    click(/^Pepe/);
    expect(screen.getByLabelText("Reply")).toHaveValue("");
    click("Continue");
    await waitFor(() => reply({ token: "Pepe" }));
  });

  it.each<[string, string, string | undefined]>([
    ["help", "help", undefined],
    ["help_me_decide", "Help me decide", undefined],
    ["help_decide", "Help me decide", undefined],
    ["help_me_decide", "Help me decide on Pepe", "help_me_decide"],
  ])(
    "a note replaces only an exact Help choice (%s, %s)",
    async (id, label, selection) => {
      const form = choice("Pepe", id);
      form.fields[0]!.options[1]!.label = label;
      guided(form);
      click(new RegExp("^" + label));
      fireEvent.change(screen.getByLabelText("Reply"), {
        target: { value: "The one on Base" },
      });
      click("Continue");
      await waitFor(() =>
        reply({
          token: { reply: "The one on Base", ...(selection && { selection }) },
        }),
      );
    },
  );

  it("does not repeat the agent's own or show outside guest chat", () => {
    guided(choice("Pepe", "help"));
    expect(help()).toHaveLength(0);
    cleanup();
    open(choice("Pepe"));
    expect(help()).toHaveLength(0);
  });
});

describe("Full-page guest controls", () => {
  const slot = document.createElement("div");
  beforeEach(() => {
    document.body.append(slot);
  });
  afterEach(() => slot.remove());

  it("keeps context on the owning request and submits only the chosen ID", async () => {
    const next = guided(
      {
        ...formRequest,
        fields: [
          {
            name: "asset",
            label: "Which coin?",
            field_type: "select",
            required: true,
            options: [
              { id: "btc", label: "Bitcoin" },
              { id: "eth", label: "Ether" },
            ],
          },
        ],
        onboarding: { facts: [{ text: "Compare to the previous record." }] },
      },
      slot,
    );
    expect(screen.getByText("Compare to the previous record.")).toBeVisible();
    click("Ether");
    click("Continue");
    await waitFor(() => reply({ asset: "eth" }));
    next({ ...options });
    expect(screen.queryByText("Compare to the previous record.")).toBeNull();
  });

  it("puts what helps to choose above the choices, where it can be read", () => {
    guided(
      {
        ...formRequest,
        fields: [
          {
            name: "view",
            label: "Your view?",
            description: "One day does not show a trend.",
            field_type: "select" as const,
            required: true,
            options: [
              { id: "up", label: "Higher" },
              { id: "down", label: "Lower" },
            ],
          },
        ],
      },
      slot,
    );
    const hint = screen.getByText("One day does not show a trend.");
    const choice = screen.getByRole("button", { name: "Higher" });
    expect(
      hint.compareDocumentPosition(choice) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  const pick = (
    options: { id: string; label: string; description?: string }[],
  ) =>
    guided(
      {
        ...formRequest,
        fields: [
          {
            name: "asset",
            label: "Which asset?",
            field_type: "select",
            required: true,
            options,
          },
        ],
      },
      slot,
    );
  const keys = () =>
    [...slot.querySelectorAll("[data-kind=keys] .aomi-guided-option")].map(
      (key) => key.textContent!.trim(),
    );
  const base = "token:eip155:8453/0x" + "a".repeat(40);
  const ethereum = "token:eip155:1/0x" + "b".repeat(40);

  it("puts plain assets on the keyboard and submits the chosen ID", async () => {
    pick([
      { id: "BTC", label: "BTC" },
      { id: "token:ETH", label: "ETH" },
      { id: "asset:sol", label: "SOL" },
      { id: "gold", label: "Gold" },
    ]);
    expect(keys()).toEqual(["BTC", "ETH", "SOL", "Gold"]);
    click("ETH");
    click("Continue");
    await waitFor(() => reply({ asset: "token:ETH" }));
  });

  it("keeps on a key only what tells two assets apart", () => {
    pick([
      { id: base, label: "USDC" },
      { id: ethereum, label: "USDC" },
      { id: ethereum.replace(/b/g, "c"), label: "USDT on Ethereum" },
    ]);
    expect(keys()).toEqual(["USDC Base", "USDC Ethereum", "USDT on Ethereum"]);
    cleanup();
    pick([
      { id: base, label: "Coinbase Wrapped BTC" },
      { id: ethereum, label: "Coinbase Wrapped BTC" },
    ]);
    expect(keys()).toEqual([
      "Coinbase Wrapped BTC Base",
      "Coinbase Wrapped BTC Ethereum",
    ]);
    cleanup();
    pick([
      { id: base, label: "USDC", description: "Native" },
      { id: base.replace(/a/g, "d"), label: "USDC", description: "Bridged" },
      { id: base.replace(/a/g, "e"), label: "DAI", description: "Stable" },
    ]);
    expect(keys()).toEqual(["USDC Native", "USDC Bridged", "DAI"]);
  });

  it.each(["holding:w_1/eip155:8453/0x" + "ab".repeat(20), "wallet:w_1"])(
    "keeps a choice that belongs to a wallet in the box (%s)",
    (id) => {
      pick([
        { id, label: "USDC" },
        { id: "token:ETH", label: "ETH" },
      ]);
      expect(slot).toBeEmptyDOMElement();
      expect(screen.getByRole("button", { name: /ETH/ })).toBeInTheDocument();
    },
  );

  it("replaces a submitted Help question with live choices", async () => {
    const form = {
      ...formRequest,
      fields: [
        {
          name: "view",
          label: "Your view?",
          field_type: "select" as const,
          required: true,
          options: [
            { id: "up", label: "Higher" },
            { id: "down", label: "Lower" },
            { id: "help_me_decide", label: "Help me decide" },
          ],
        },
      ],
    };
    const next = guided(form, slot);
    click("Help me decide");
    click("Continue");
    await waitFor(() => reply({ view: "help_me_decide" }));
    next({ ...form, call_id: "follow-up" });
    click("Lower");
    expect(screen.getByRole("button", { name: "Lower" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    click("Continue");
    await waitFor(() =>
      expect(runtimeState.respondToAction).toHaveBeenLastCalledWith("act-2", {
        status: "user_input",
        value: { view: "down" },
      }),
    );
  });
  describe("an amount", () => {
    const page = document.createElement("div");
    page.className = "aomi-guided-page";
    beforeEach(() => {
      document.body.append(page);
      page.append(slot);
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
      vi.stubGlobal("matchMedia", () => ({ matches: false }));
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          disconnect() {}
        },
      );
      size(1440, 900);
    });
    afterEach(() => {
      page.remove();
      vi.restoreAllMocks();
    });
    const size = (width: number, height: number) => {
      vi.spyOn(page, "clientWidth", "get").mockReturnValue(width);
      vi.spyOn(page, "clientHeight", "get").mockReturnValue(height);
    };
    const ask = (quantity: object) =>
      guided(
        {
          ...formRequest,
          fields: [
            {
              name: "size",
              label: "How much?",
              field_type: "amount",
              required: true,
              quantity: {
                token: "USDC",
                decimals: 6,
                max: "1000",
                ...quantity,
              },
            },
          ],
        },
        slot,
      );
    const type = (...keys: string[]) =>
      keys.forEach((key) =>
        fireEvent.keyDown(document.activeElement!, { key }),
      );
    const last = () => screen.getByRole("button", { name: "Continue" });

    it("takes an amount from the keys on screen and sends it once", async () => {
      ask({ max: "5000" });
      expect(screen.queryByRole("slider")).toBeNull();
      expect(screen.getByText("Type an amount, up to 5,000 USDC"));
      expect(screen.getByText("No amount yet")).toBeInTheDocument();
      expect(last()).toBeDisabled();
      for (const key of ["2", "5", "0", "0", "1", "Delete"]) click(key);
      expect(screen.getAllByText("2,500 USDC")).not.toHaveLength(0);
      const submit = last();
      fireEvent.click(submit);
      fireEvent.click(submit);
      await waitFor(() => reply({ size: "2500" }));
      expect(runtimeState.respondToAction).toHaveBeenCalledTimes(1);
    });

    it("takes the computer's own keys, but never from a field or a shortcut", async () => {
      ask({});
      expect(screen.getByRole("group", { name: "How much?" })).toHaveFocus();
      type("2", "5", "6", "Backspace", "0", ".", "5");
      expect(screen.getAllByText("250.5 USDC")).not.toHaveLength(0);
      fireEvent.keyDown(document.activeElement!, { key: "1", metaKey: true });
      const field = document.body.appendChild(document.createElement("input"));
      fireEvent.keyDown(field, { key: "7" });
      fireEvent.keyDown(field, { key: "Enter" });
      field.remove();
      expect(screen.getAllByText("250.5 USDC")).not.toHaveLength(0);
      expect(runtimeState.respondToAction).not.toHaveBeenCalled();
      type("Enter", "Enter");
      await waitFor(() => reply({ size: "250.5" }));
      expect(runtimeState.respondToAction).toHaveBeenCalledTimes(1);
    });

    it("says why an amount over the limit cannot be sent", () => {
      ask({});
      type("2", "5", "0", "0", "9", "Enter");
      expect(screen.getAllByText("2,500 USDC")).not.toHaveLength(0);
      expect(screen.getByRole("alert")).toHaveTextContent("Max 1,000");
      expect(last()).toBeDisabled();
      expect(runtimeState.respondToAction).not.toHaveBeenCalled();
      click("Delete");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(last()).toBeEnabled();
    });

    it("sends an amount again only when asked, and reads the chat again on a conflict", async () => {
      const fail = (status: number, code: string) =>
        runtimeState.respondToAction.mockRejectedValueOnce(
          new AomiApiError(status, code, code.replaceAll("_", " ")),
        );
      ask({});
      type("2", "5");
      fail(502, "agent_request_failed");
      fireEvent.click(last());
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("That didn’t go through. Try again.");
      expect(runtimeState.respondToAction).toHaveBeenCalledTimes(1);
      expect(runtimeState.refreshThread).not.toHaveBeenCalled();

      fail(409, "action_conflict");
      fireEvent.click(last());
      await waitFor(() => expect(last()).toBeEnabled());
      expect(runtimeState.refreshThread).toHaveBeenCalledTimes(1);

      fail(422, "invalid_action");
      fireEvent.click(last());
      expect(await screen.findByText("invalid action")).toBeVisible();

      fireEvent.click(last());
      await waitFor(() =>
        expect(runtimeState.respondToAction).toHaveBeenCalledTimes(4),
      );
      reply({ size: "25" });
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("has a point for a small limit and stops after the token's decimals", async () => {
      ask({ token: "ETH", decimals: 2, max: "2" });
      for (const key of ["Point", "2", "5", "1", "1"]) click(key);
      expect(screen.getAllByText("0.251 ETH")).not.toHaveLength(0);
      expect(screen.getByRole("alert")).toHaveTextContent("Up to 2 decimals");
      expect(last()).toBeDisabled();
      click("Delete");
      fireEvent.click(last());
      await waitFor(() => reply({ size: "0.25" }));
    });

    it.each([null, undefined])(
      "takes any amount when max is %s",
      async (max) => {
        ask({ max });
        expect(screen.getByText("Type an amount")).toBeInTheDocument();
        type(..."123456789012345");
        expect(screen.getAllByText("123,456,789,012 USDC")).not.toHaveLength(0);
        click("Point");
        click("5");
        expect(screen.queryByText(/up to|max/i)).toBeNull();
        expect(screen.queryByRole("alert")).toBeNull();
        fireEvent.click(last());
        await waitFor(() => reply({ size: "123456789012.5" }));
      },
    );

    it.each(["0", "5"])("has no keys when max %s is not above min", (max) => {
      ask({ min: "5", max });
      expect(page.querySelector("[data-kind=keypad]")).toBeNull();
      expect(screen.getByRole("button", { name: "Skip" })).toBeInTheDocument();
    });

    it("keeps the message box away until the guest wants to write", async () => {
      ask({});
      const box = () => screen.queryByRole("textbox");
      expect(box()).toBeNull();
      type("2");
      click("Write instead");
      fireEvent.change(box()!, { target: { value: "Half of it" } });
      click("Use the keys");
      expect(box()).toBeNull();
      expect(screen.getByRole("group", { name: "How much?" })).toHaveFocus();
      click("Write instead");
      expect(box()).toHaveValue("");
      fireEvent.change(box()!, { target: { value: "As little as I can" } });
      click("Send");
      await waitFor(() =>
        reply({ size: { reply: "As little as I can", selection: "2" } }),
      );
    });

    it("can be skipped without the message box", async () => {
      ask({});
      click("Skip");
      await waitFor(() => expect(runtimeState.rejectAction).toHaveBeenCalled());
    });

    it("has no point where whole numbers are enough", () => {
      ask({});
      expect(screen.queryByRole("button", { name: "Point" })).toBeNull();
    });

    it("has the same keys on every page size, in the order of that page", async () => {
      const names = () =>
        screen
          .getByRole("group", { name: "How much?" })
          .textContent!.replace("Continue", "");
      const order = (width: number, height: number, quantity = {}) => {
        size(width, height);
        ask(quantity);
        expect(screen.queryByRole("slider")).toBeNull();
        expect(slot.querySelector("input")).toBeNull();
        const found = [
          names(),
          document.querySelector("section")!.dataset.shape,
        ];
        cleanup();
        return found;
      };
      expect(order(1440, 900)).toEqual(["1234567890", "wide"]);
      expect(order(1280, 640)).toEqual(["1234567890", "wide"]);
      expect(order(390, 844)).toEqual(["1234567890", "tall"]);
      expect(order(390, 844, { max: "2" })).toEqual(["123456789.0", "tall"]);
      expect(order(844, 390)).toEqual(["1234567890", "plain"]);
      size(390, 844);
      ask({});
      for (const key of ["2", "5", "0"]) click(key);
      fireEvent.click(last());
      await waitFor(() => reply({ size: "250" }));
    });
  });
});
