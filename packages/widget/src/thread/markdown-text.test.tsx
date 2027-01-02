import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  TextMessagePartProvider,
  ThreadPrimitive,
  useExternalStoreRuntime,
  useMessage,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { describe, expect, it, vi } from "vitest";

const parse = vi.hoisted(() => vi.fn());
vi.mock("remark-gfm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remark-gfm")>();
  return {
    default: function (
      this: ThisParameterType<typeof actual.default>,
      ...args: Parameters<typeof actual.default>
    ) {
      parse();
      return actual.default.apply(this, args);
    },
  };
});
const registry = vi.hoisted(() => ({ value: [] as unknown[] }));
vi.mock("@/account/transport", async (original) => ({
  ...(await original<typeof import("@/account/transport")>()),
  useAomi: () => ({
    raw: { searchTokens: async () => ({ results: registry.value }) },
  }),
}));
import { wallet } from "@/test/trace-fixtures";
import { MarkdownText } from "./markdown-text";

const address = "0x1111111111111111111111111111111111111111";
const displayedText = `Observed **balance** for ${address}`;
function AssistantMessage() {
  const text = useMessage((state) =>
    state.content[0].type === "text" ? state.content[0].text : "",
  );
  return (
    <MessagePrimitive.Root>
      <TextMessagePartProvider text={text}>
        <MarkdownText reply />
      </TextMessagePartProvider>
    </MessagePrimitive.Root>
  );
}
function Fixture({
  result,
  text = displayedText,
  display,
  prompt = "",
  earlier,
}: {
  result: unknown;
  text?: string;
  display?: unknown;
  prompt?: string;
  /** The display of a step in an answer above. */
  earlier?: unknown;
}) {
  const messages: ThreadMessageLike[] = [
    ...(earlier
      ? [
          {
            id: "earlier",
            role: "assistant" as const,
            content: [
              { type: "text" as const, text: "" },
              {
                type: "tool-call" as const,
                toolCallId: "before",
                toolName: "commit",
                args: {},
                result: {},
                display: earlier,
              },
            ],
          },
        ]
      : []),
    { id: "question", role: "user", content: prompt },
    {
      id: "message",
      role: "assistant",
      content: [
        { type: "text", text },
        {
          type: "tool-call",
          toolCallId: "tool",
          toolName: "balance",
          args: {},
          result,
          ...(display ? { display } : {}),
        },
      ],
    },
  ];
  const runtime = useExternalStoreRuntime({
    messages,
    isRunning: true,
    onNew: async () => {},
    convertMessage: (message) => message,
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root>
        <ThreadPrimitive.Messages
          components={{ UserMessage: () => null, AssistantMessage }}
        />
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

describe("Markdown display publication", () => {
  it("keeps streaming drawings out of the code renderer, including split headers", async () => {
    const view = render(<Fixture result={{}} text={"~~~ch"} />);
    expect(view.container.querySelector("pre")).toBeNull();
    for (const [source, label] of [
      ["~~~chart bar usd\nETH | 1\nBTC | 2", "Drawing chart…"],
      ["```mermaid\nflowchart LR\nA", "Drawing diagram…"],
    ] as const) {
      view.rerender(<Fixture result={{}} text={source} />);
      expect(await screen.findByText(label)).toBeInTheDocument();
      expect(view.container.querySelector("pre")).toBeNull();
    }
    view.rerender(
      <Fixture
        result={{}}
        text={'```mermaid\nflowchart LR\nA["Send"] --> B["Receive"]\n```'}
      />,
    );
    expect(
      await screen.findByLabelText("Illustrative flow"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Drawing diagram…")).toBeNull();
    view.rerender(<Fixture result={{}} text={"~~~js\nlet a = 1"} />);
    await waitFor(() =>
      expect(view.container.querySelector("pre")).toBeTruthy(),
    );
  });
  it("names a token by a label from an earlier answer", async () => {
    render(
      <Fixture
        result={{}}
        text="Deposited 5 {{out:t9/x0}} and {{out:t9/x1}}"
        earlier={{
          references: {
            "out:t9/x0": {
              chip: {
                kind: "token",
                icon: "token:usdc",
                label: "USDC",
                chain: "eip155:42161",
                address,
              },
            },
          },
        }}
      />,
    );
    expect(await screen.findByText("USDC")).toBeInTheDocument();
    expect(screen.getAllByText("Reference unavailable")).toHaveLength(1);
  });
  it("draws styled Mermaid examples using Aomi boxes and arrows only", async () => {
    const source = `~~~mermaid
flowchart LR
    E["{{asset:ETH}}"] -->|Stake| L["{{package:aomi/lido}}"]
    L -->|Receive| W["{{asset:wstETH}}"]
    W -->|Supply| A["{{package:aomi/aave}}"]

    classDef token fill:#e6fffa,stroke:#319795,color:#234e52
    classDef protocol fill:#fff5e6,stroke:#dd6b20,color:#744210
    class E,W token
    class L,A protocol
~~~`;
    const { container } = render(<Fixture result={{}} text={source} />);
    const figure = await screen.findByLabelText("Illustrative flow");
    expect(figure.querySelectorAll("[data-flow-node]")).toHaveLength(4);
    expect(figure.querySelectorAll("[data-flow-path]")).toHaveLength(3);
    expect(figure.innerHTML).not.toContain("#e6fffa");
    expect(figure.innerHTML).not.toContain("classDef");
    expect(container.querySelector("pre")).toBeNull();
  });

  it("draws both mock flows with inline assets and network labels", async () => {
    const source = `~~~mermaid
flowchart LR
  A["Mock: {{asset:ETH}}"] -->|Stake| B["{{package:aomi/lido}}"]
  B -->|Receive| C["{{asset:stETH}}"]
  D["Mock: {{asset:USDC}}"] -->|Supply| E["{{package:aomi/aave}}"]
  E -->|Receive| F["{{asset:aUSDC}}"]
  D -->|Deposit| G["{{package:aomi/morpho}}"]
  G -->|Receive| H["Vault shares"]
~~~

~~~mermaid
flowchart LR
  A["Mock: {{asset:USDC}} on {{chain:eip155:1}}"] -->|Bridge| B["{{asset:USDC}} on {{chain:eip155:8453}}"]
  B -->|Swap| C["{{package:aomi/uniswap}}"]
  C -->|Receive| D["{{asset:ETH}} on {{chain:eip155:8453}}"]
~~~`;
    const { container } = render(<Fixture result={{}} text={source} />);
    const figures = await screen.findAllByLabelText("Illustrative flow");
    expect(figures).toHaveLength(2);
    expect(figures[0]!.querySelectorAll("[data-flow-path]")).toHaveLength(6);
    expect(figures[0]!.querySelector('[data-flow-node="A"]')).toHaveTextContent(
      /Mock:.*ETH/i,
    );
    expect(figures[1]!.querySelectorAll("[data-flow-path]")).toHaveLength(3);
    expect(figures[1]!.querySelector('[data-flow-node="A"]')).toHaveTextContent(
      /Mock:.*USDC.*on Ethereum/i,
    );
    expect(figures[1]!.querySelector('[data-flow-node="B"]')).toHaveTextContent(
      /USDC.*on Base/i,
    );
    expect(container.textContent).not.toContain("{{");
    expect(container.querySelector("pre")).toBeNull();
  });

  it("only projects a principal stated in dollars", async () => {
    const text = "~~~chart bar apy principal_usd=5000\nA | 5\nB | 4\n~~~";
    const view = render(
      <Fixture result={{}} prompt="I have 5000 ETH" text={text} />,
    );
    await screen.findByText("Annual percentage yield");
    expect(screen.queryByText("Yearly USD")).toBeNull();
    view.unmount();
    render(<Fixture result={{}} prompt="Assume $5,000 invested" text={text} />);
    expect(await screen.findByText("Yearly USD")).toBeInTheDocument();
  });
  it("retains the host's tool display through the assistant runtime", async () => {
    const display = {
      references: {
        "out:t1/in": {
          entity: "asset:USDC",
          amount: "100",
          chain: "eip155:8453",
        },
        "out:t1/out": {
          entity: "asset:WETH",
          amount: "0.031",
          chain: "eip155:8453",
        },
        "out:t1/route": {
          edges: [
            {
              from: "out:t1/in",
              to: "out:t1/out",
              venue: "package:aomi/uniswap",
            },
          ],
        },
      },
    };
    render(
      <Fixture
        result={{}}
        display={display}
        text={
          '~~~mermaid\nflowchart LR\nA["{{out:t1/in}}"] -->|{{package:aomi/uniswap}}| B["{{out:t1/out}}"]\n~~~'
        }
      />,
    );
    expect(await screen.findByLabelText("Quoted route")).toBeInTheDocument();
    expect(screen.getByText("100")).toBeInTheDocument();
  });
  it("resolves display references in a delegated note without a reply scope", () => {
    const { container } = render(
      <TextMessagePartProvider text="**{{asset:LsETH}}** and `{{asset:STETH}}` on {{chain:eip155:8453}}">
        <MarkdownText />
      </TextMessagePartProvider>,
    );
    expect(container).toHaveTextContent("LSETH and STETH on Base");
    expect(container.textContent).not.toContain("{{");
  });

  it("renders the yield and portfolio table labels without exposing template syntax", async () => {
    const chip = wallet("rabby", "Savings", address);
    const { container } = render(
      <Fixture
        result={{}}
        display={{ references: { "out:t1/owner": { chip } } }}
        text={[
          "**{{asset:LSETH}}** and `{{asset:STETH}}`",
          "",
          "Asset | Chain | Wallet",
          "--- | --- | ---",
          "[{{asset:LsETH}}](https://example.com) | {{CHAIN:EIP155:8453}} | {{out:t1/owner}}",
        ].join("\n")}
      />,
    );
    expect(await screen.findByText("Savings")).toBeVisible();
    expect(screen.getByText("Base")).toBeVisible();
    expect(screen.getByRole("link", { name: "LSETH" })).toHaveAttribute(
      "href",
      "https://example.com",
    );
    expect(container.textContent).not.toContain("{{");
  });

  it("uses the same marks in tables and charts and leaves code alone", async () => {
    render(
      <Fixture
        result={{}}
        text={[
          "Chain | P&L",
          "--- | ---",
          "{{chain:eip155:8453}} | {{pnl:+2.4%}}",
          "",
          "`const example = {{chain:base}}`",
          "",
          "~~~chart bar usd",
          "chain:base | 123",
          "chain:ethereum | 42",
          "~~~",
        ].join("\n")}
      />,
    );
    expect((await screen.findAllByText("Base")).length).toBeGreaterThanOrEqual(
      2,
    );
    expect(screen.getByText("+2.4%")).toHaveClass("text-aomi-success");
    expect(screen.getByText("const example = {{chain:base}}").tagName).toBe(
      "CODE",
    );
    expect(screen.getByText("Ethereum")).toBeInTheDocument();
  });
  it("does not turn a tool's arbitrary result into a verified chart", async () => {
    render(
      <Fixture
        result={{ references: { "out:t1/price": { unit: "series" } } }}
        text={"~~~chart line usd\nout:t1/price\n~~~"}
      />,
    );
    expect(await screen.findByText(/Chart unavailable/)).toBeInTheDocument();
  });
  it("does not parse unchanged text for unrelated tool updates, but renders changed text and explorer meaning immediately", async () => {
    parse.mockClear();
    const view = render(<Fixture result={{ rows: [{ balance: "1" }] }} />);
    await screen.findByText("balance", { selector: "strong" });
    const initialParses = parse.mock.calls.length;
    expect(initialParses).toBeGreaterThan(0);
    for (let step = 0; step < 10; step++) {
      await act(async () =>
        view.rerender(
          <Fixture result={{ rows: [{ balance: String(step) }] }} />,
        ),
      );
    }
    expect(parse).toHaveBeenCalledTimes(initialParses);
    await act(async () =>
      view.rerender(
        <Fixture
          result={{ rows: [] }}
          text={`Updated **balance** for ${address}`}
        />,
      ),
    );
    expect(screen.getByText(/Updated/)).toBeVisible();
    expect(parse.mock.calls.length).toBeGreaterThan(initialParses);

    await act(async () =>
      view.rerender(
        <Fixture
          text={`Updated **balance** for ${address}`}
          result={{ address, chain_id: 1 }}
        />,
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: new RegExp(address) }),
      ).toHaveAttribute("href", `https://etherscan.io/address/${address}`),
    );
    const linkedParses = parse.mock.calls.length;
    await act(async () =>
      view.rerender(
        <Fixture
          text={`Updated **balance** for ${address}`}
          result={{ address, chain_id: 1, balance: "2" }}
        />,
      ),
    );
    expect(parse).toHaveBeenCalledTimes(linkedParses);
    await act(async () =>
      view.rerender(
        <Fixture
          text={`Updated **balance** for ${address}`}
          result={{ address, chain_id: 8453 }}
        />,
      ),
    );
    expect(
      screen.getByRole("link", { name: new RegExp(address) }),
    ).toHaveAttribute("href", `https://basescan.org/address/${address}`);
    expect(parse.mock.calls.length).toBeGreaterThan(linkedParses);
    await act(async () => view.rerender(<Fixture result={{ rows: [] }} />));
    expect(
      screen.queryByRole("link", { name: new RegExp(address) }),
    ).toBeNull();
  });

  it("reads a plan saved in an old answer as a list, and other blocks as code", async () => {
    const plan =
      "~~~plan\nYou put in | $372 | your USDC on Base\nAave APY now | 4.2%\n~~~";
    const view = render(<Fixture result={{}} text={plan} />);
    expect(
      (await screen.findAllByRole("listitem")).map((row) => row.textContent),
    ).toEqual(["You put in: $372 (your USDC on Base)", "Aave APY now: 4.2%"]);
    expect(view.container.querySelector("pre")).toBeNull();
    view.rerender(<Fixture result={{}} text={"~~~plan\nnpm run plan\n~~~"} />);
    await waitFor(() =>
      expect(view.container.querySelector("pre")).toHaveTextContent(
        "npm run plan",
      ),
    );
    expect(screen.queryByRole("listitem")).toBeNull();
  });
  it("keeps HTML inert and draws the supported flowchart subset", async () => {
    const htmlMarkdown = [
      "Here is a sketch:",
      "",
      "```html",
      "<section><h1>Onboarding Flow</h1></section>",
      "```",
    ].join("\n");

    const view = render(<Fixture result={{}} text={htmlMarkdown} />);
    expect(await screen.findByText(/Onboarding Flow/)).toBeInTheDocument();
    expect(view.container.querySelector("iframe")).toBeNull();

    const mermaidMarkdown = [
      "```mermaid",
      "flowchart LR",
      "A[Sign In] --> B[Fund Wallet]",
      "```",
    ].join("\n");

    view.unmount();
    const diagram = render(<Fixture result={{}} text={mermaidMarkdown} />);
    expect(
      await screen.findByLabelText("Illustrative flow"),
    ).toBeInTheDocument();
    expect(screen.getByText("Sign In")).toBeInTheDocument();
    expect(diagram.container.querySelector("iframe")).toBeNull();
  });
});
describe("reference previews", () => {
  const base = "eip155:8453";
  const token = (label: string, chain: string, amount: string) => ({
    chain,
    amount,
    entity: "token:" + chain + "/" + address,
    chip: {
      kind: "token",
      chain,
      address,
      name: label,
      label,
      icon: "token:" + label.toLowerCase(),
    },
  });
  const result = {};
  it("keeps venues plain and reuses the quoted output token for the minimum", async () => {
    const display = {
      references: {
        "out:t1/in": token("USDC", base, "9900"),
        "out:t1/out": token("USDT", base, "9899"),
        "out:t1/venue0": {
          chip: { kind: "text", icon: "glyph:quote", label: "Nordstern" },
        },
        "out:t1/route": {
          edges: [
            { from: "out:t1/in", to: "out:t1/out", venue: "out:t1/venue0" },
          ],
          minimum: "9892.752433 USDT",
        },
      },
    };
    const { container } = render(
      <Fixture
        result={result}
        display={display}
        text={
          '{{package:aomi/nordstern}}\n\n~~~mermaid\nflowchart LR\nA["{{out:t1/in}}"] -->|{{out:t1/venue0}}| B["{{out:t1/out}}"]\n~~~'
        }
      />,
    );
    await screen.findByText("Quoted minimum");
    expect(screen.getAllByText("Nordstern")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Nordstern" })).toBeNull();
    expect(container.querySelector("figcaption")).toHaveTextContent(
      "9892.752433 USDT",
    );
    expect(
      container.querySelector("figcaption [role=button]"),
    ).toHaveTextContent("USDT");
  });
  for (const [network, title] of [
    [base, "Swap quote"],
    ["eip155:42161", "Bridge quote"],
  ] as const) {
    it(
      "opens a " + title + " without a route, and dismisses with Escape",
      async () => {
        const display = {
          references: {
            "out:t1/in": token("USDT", base, "250"),
            "out:t1/out": {
              ...token("USDC", network, "249.90"),
              minimum: "248.65 USDC",
            },
          },
        };
        render(
          <Fixture
            result={result}
            display={display}
            text="Estimate: 249.90 {{out:t1/out}}."
          />,
        );
        const ref = await screen.findByRole("button", { name: "USDC" });
        expect(screen.queryByRole("dialog")).toBeNull();
        fireEvent.click(ref);
        const card = await screen.findByRole("dialog");
        expect(card).toHaveTextContent(title);
        expect(card).toHaveTextContent("250USDT in");
        expect(card).toHaveTextContent("249.90USDC out");
        expect(card).toHaveTextContent("248.65 USDC");
        expect(card).not.toHaveTextContent(/Confirmed|sent|Dismiss/);
        if (network !== base) expect(card).toHaveTextContent(/Base.*Arbitrum/);
        fireEvent.keyDown(document, { key: "Escape" });
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      },
    );
  }
  it("keeps a token link scoped to the deployment, without a nearby quote or the link's spoofed name", async () => {
    const display = {
      references: {
        "out:t1/in": token("USDT", "eip155:1", "250"),
        "out:t1/out": token("USDC", base, "249.90"),
      },
    };
    const href = "https://basescan.org/token/" + address;
    render(
      <Fixture
        result={result}
        display={display}
        text={"[FAKE](" + href + ")"}
      />,
    );
    const link = await screen.findByRole("link", { name: "USDC" });
    expect(link).toHaveAttribute("href", href);
    fireEvent.pointerEnter(link, { pointerType: "mouse" });
    const card = await screen.findByRole("dialog");
    expect(card).toHaveTextContent("Base");
    expect(card).not.toHaveTextContent(/quote|FAKE|249.90/);
    fireEvent.pointerLeave(link);
    fireEvent.pointerEnter(card);
    await new Promise((resolve) => setTimeout(resolve, 220));
    expect(card).toBeInTheDocument();
    fireEvent.pointerLeave(card);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  describe("a link to a token's contract", () => {
    /** What the link shows, and the card behind it. */
    const shown = async (
      text: string,
      {
        chip,
        kind = "token",
        title = "",
        to = address,
      }: {
        chip?: object;
        kind?: "token" | "address";
        title?: string;
        to?: string;
      } = {},
    ) => {
      const href = `https://basescan.org/${kind}/${to}`;
      const fact = token("USDC", base, "1");
      const { container, unmount } = render(
        <Fixture
          result={result}
          display={{
            references: chip
              ? { "out:t1/out": { ...fact, chip: { ...fact.chip, ...chip } } }
              : {},
          }}
          text={`[${text}](${href}${title})`}
        />,
      );
      // Let the registry answer, so its name could replace the text.
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      await waitFor(() =>
        expect(container.querySelector("a")).toHaveAttribute("href", href),
      );
      const link = container.querySelector("a")!;
      const label = link.textContent!.replace(" on Base explorer", "");
      const images = link.querySelectorAll("img").length;
      fireEvent.pointerEnter(link.parentElement!);
      const card = (await screen.findByRole("dialog")).textContent;
      unmount();
      return { label, images, card, title: link.title };
    };
    const vouched = { vouched: true };
    const figures = [
      "2.9829%",
      "**3.03%** APY",
      "12 bps APR",
      "$1.2M",
      "$5M",
      "1,250.5",
      "1,250.5 USDC",
      "$1.2M USDC",
      "12 bps",
      "1.5x",
      "(2.98%)",
      "2.1% – 3.4%",
    ];
    /** The rate stays and the verified name replaces the words. */
    const rates = {
      "2.98% Compound market": "2.98% USDC",
      "2.98% Compound v3": "2.98% USDC",
      "3.01% Aave v3 pool": "3.01% USDC",
      "2.98% cUSDCv3 (v3)": "2.98% USDC",
      "2.98% USDC.e2": "2.98% USDC",
      "**2.98%** supply APY": "2.98% USDC",
      "(2.98%) FAKE": "(2.98%) USDC",
      "12 bps FAKE": "12 bps USDC",
      "2.1% – 3.4% FAKE": "2.1% – 3.4% USDC",
    };
    const names = [
      "FAKE",
      "FAKE 250",
      "250 FAKE",
      "250 usdc",
      "250 APR",
      "250 APY",
      "$250 APR",
      "$1.2 million USDC",
      "5 billion",
      "30 day yield",
      "2.98% to 3.4%",
      "2.98% of 5 FAKE",
      "2.98% / 3.1%",
      "2.98% /3.1%",
      "2.98% (3.1%)",
      "2.98% to3.1%",
      "2.98% of $5",
      "2.98% + FAKE",
      "2.98% less -3.1%",
      "2.98% v٣",
      "2.98% ![FAKE](https://example.com/x.png)",
      "1FAKE",
      "1inch",
      "**1**inch",
      "0x",
      "0x protocol",
      "5T",
      "10M",
      "5B",
      "5K",
      "5T tokens",
      "250\u200bFAKE",
      "250\u202e FAKE",
      "(2.98%",
      "`2.98%`",
      "![FAKE](https://example.com/x.png) 2.98%",
      address,
    ];

    it("keeps a figure, with the verified name in its card", async () => {
      for (const text of figures) {
        const { label, card } = await shown(text, { chip: vouched });
        expect(label).toBe(text.replaceAll("*", ""));
        expect(card).toContain("USDC");
      }
    });
    it("puts the verified name after a rate that words follow", async () => {
      for (const [text, want] of Object.entries(rates)) {
        const { label, images } = await shown(text, { chip: vouched });
        expect([text, label, images]).toEqual([text, want, 0]);
      }
    });
    it.each(names)("replaces %j with the verified name", async (text) => {
      const { label, images } = await shown(text, { chip: vouched });
      expect([label, images]).toEqual(["USDC", 0]);
    });
    // A pattern that backtracks would never finish one of these.
    it.each([
      ["words before a number", `2.98% ${"a ".repeat(3000)}3`, "USDC"],
      ["words", `2.98% ${"a ".repeat(3000)}v3`, "2.98% USDC"],
      ["digits", `${"1".repeat(9000)}!`, "USDC"],
      ["groups", `1${",111".repeat(3000)} – 1${",111".repeat(3000)}!`, "USDC"],
    ])("reads a very long link of %s", async (_, text, want) => {
      expect((await shown(text, { chip: vouched })).label).toBe(want);
    });
    it("says so in the card of an unverified token, and drops a title", async () => {
      for (const [text, want] of [
        ["2.98%", "2.98%"],
        ["2.98% FAKE", "2.98% USDC"],
        ["250 USDC", "USDC"],
      ] as const) {
        const { label, card } = await shown(text, { chip: { vouched: false } });
        expect(label).toBe(want);
        expect(card).toContain("Unverified token");
        const lookalike = { vouched: true, lookalike: true };
        expect((await shown(text, { chip: lookalike })).label).toBe(want);
      }
      const titled = await shown("2.98%", { chip: vouched, title: ' "FAKE"' });
      expect(titled.title).toBe("");
    });
    it("does the same when only the registry knows the contract", async () => {
      // The reported case: Compound's rate became `cUSDCv3`.
      const comet = "0x2222222222222222222222222222222222222222";
      registry.value = [
        {
          symbol: "cUSDCv3",
          name: "Compound USDC",
          icon: null,
          deployments: [{ chain: base, address: comet }],
        },
      ];
      const seen = (text: string) =>
        shown(text, { kind: "address", to: comet });
      const { label, card } = await seen("2.9829%");
      expect(label).toBe("2.9829%");
      expect(card).toContain("Compound USDC");
      const market = await seen("2.98% Compound market");
      expect(market.label).toBe("2.98% cUSDCv3");
      expect(market.card).toContain("Compound USDC");
      expect((await seen("10 cUSDCv3")).label).toBe("10 cUSDCv3");
      for (const text of ["FAKE", "10 USDC"])
        expect((await seen(text)).label).toBe("cUSDCv3");
    });
  });
  it("never combines endpoints from separate quotes", async () => {
    render(
      <Fixture
        result={result}
        text="{{out:t2/out}}"
        display={{
          references: {
            "out:t1/in": token("USDT", base, "250"),
            "out:t2/out": token("USDC", base, "249.90"),
          },
        }}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "USDC" }));
    expect(await screen.findByRole("dialog")).not.toHaveTextContent("quote");
  });
});
