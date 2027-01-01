// @vitest-environment node
import { describe, it, expect } from "vitest";
import { stripVTControlCharacters as strip } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import type { Event } from "@aomi-labs/client";
import { timeline, type TurnView } from "./timeline";
const text = (content: string, event_id = "final") =>
  ({ type: "message", sender: "agent", content, event_id }) as Event;
const tool = (id: string, title: string, extra: object = {}) =>
  ({
    type: "tool_complete",
    call_id: id,
    tool_name: id,
    result: { secret: "never print this" },
    display: {
      icon: "glyph:tool",
      title: { done: title, running: "Checking" },
      chips: [],
      ...extra,
    },
  }) as unknown as Event;
function view(events: Event[], overrides: Partial<TurnView> = {}): TurnView {
  return {
    started: 0,
    ms: 60000,
    steps: [],
    commits: [],
    events,
    ...overrides,
  };
}
const labels = new Map([["wallet:w_14", "Rabby"]]);
const render = (turn: TurnView, open = true, width = 80) =>
  strip(timeline(turn, width, labels, open).lines.join("\n"));

describe("interactive turn display", () => {
  it("shows no script from the SDK fallback, only what it threw away", () => {
    const result = { error: { code: "invalid_program", phase: "draft" } };
    const display: TurnView["steps"][number]["display"] = {
      tier: 2,
      icon: "glyph:code",
      title: { done: "Code failed", running: "Running code", source: "host" },
      chips: [],
    };
    const step = { id: "c", name: "run_code", display, result };
    const event = {
      ...tool("c", "Code failed"),
      tool_name: step.name,
      result,
    } as Event;
    for (const ms of [undefined, 60000]) {
      for (const events of [[], [event]]) {
        const turn = view(events, { ms, steps: [step] });
        expect(render(turn)).not.toContain("Code failed");
      }
      const ended = (code: string) =>
        render(
          view([], { ms, steps: [{ ...step, result: { error: { code } } }] }),
        );
      expect(ended("program_check_failed")).not.toContain("Code failed");
      expect(ended("program_drafts_discarded")).toContain(
        "Prepared transactions were discarded",
      );
    }
  });
  it("says when a signature request never reached the wallet", () => {
    const shown = render(
      view([], {
        ms: 1000,
        steps: [
          {
            id: "s",
            name: "evm_commit_txs",
            result: {
              status: "preparation_failed",
              error: { code: "commit_service_unavailable" },
            },
            display: {
              tier: 0,
              icon: "glyph:sign",
              title: {
                done: "Requested swap",
                running: "Requesting",
                source: "model",
              },
              chips: [{ kind: "wallet", icon: "wallet:rabby", label: "Rabby" }],
            },
          },
        ],
      }),
    );
    expect(shown).toContain("Not prepared");
    expect(shown).toContain("Aomi’s transaction service didn’t answer");
    expect(shown).not.toContain("Requested swap");
  });
  it("keeps a late tool completion from swallowing the final answer or duplicating the draft", () => {
    const before = {
      ...text("Partial", "live"),
      message_key: "t:response",
      turn_id: "t",
      sequence: 2,
    } as Event;
    const final = {
      ...before,
      content: "Complete",
      event_id: "durable",
      sequence: 3,
    } as Event;
    const turn = view([tool("a", "First"), before, final, tool("b", "Last")]);
    expect(render(turn, false)).toContain("Complete");
    expect(render(turn)).not.toContain("Partial");
    expect(render(turn).match(/Complete/g)).toHaveLength(1);
  });
  it("shows a durable question receipt without replaying inputs", () => {
    const action = {
      type: "action",
      state: "completed",
      request: {
        type: "user_input",
        kind: "options",
        call_id: "ask",
        prompt: "Market",
        options: [{ label: "Fluid", id: "fluid" }],
      },
      result: { status: "user_input", value: { selected: "fluid" } },
    } as Event;
    const turn = view([
      { ...tool("ask", "Question"), tool_name: "ask_user" } as Event,
      action,
      text("Thanks"),
    ]);
    expect(render(turn)).toContain("Answered Market  Fluid");
    expect(render(turn, false)).toContain("Thanks");
  });
  it("keeps narration in order, requests distinct and final prose visible once", () => {
    const turn = view(
      [
        text("Checking {{wallet:w_14}}", "intro"),
        tool("one", "Checked balance"),
        tool("two", "Simulated"),
        text("Ready", "between"),
        tool("sign", "Requested", { icon: "glyph:sign" }),
        tool("again", "Requested again", { icon: "glyph:sign" }),
        text("Done"),
      ],
      { reply: "Done" },
    );
    expect(timeline(turn, 80, labels).groups.size).toBe(3);
    expect(render(turn)).toMatch(
      /Worked for 1m 0s +4 steps.*\n\nChecking Rabby[\s\S]+Simulated +2 steps[\s\S]+Ready[\s\S]+Requested[\s\S]+Done/,
    );
    expect(
      visibleWidth(render(turn, true, 37).split("\n")[0]!),
    ).toBeLessThanOrEqual(37);
    expect(render(turn).match(/Done/g)).toHaveLength(1);
    expect(render(turn, false)).toContain("Done");
    expect(render(turn, false)).not.toContain("Simulated");
    expect(render(turn)).not.toContain("secret");
  });
  it("joins updates and inline fact labels before measuring Markdown tables", () => {
    const facts = {
      references: { "out:one/f": { chip: { kind: "text", label: "Fluid" } } },
    };
    const done = tool("one", "Read", facts);
    const answer =
      "| Protocol | Assets | Value |\n| --- | --- | ---: |\n| {{out:one/f}} | {{asset:USDC}} · {{chain:eip155:8453}} | $0.30 |";
    const turn = view([
      { ...done, type: "tool_update" } as Event,
      done,
      text(answer),
    ]);
    const screen = render(turn);
    expect(screen).toMatch(/Fluid +USDC · Base +\$0.30/);
    expect(screen).not.toContain("{{");
    expect(screen).toContain("1 step");
    expect(render(turn, true, 22)).toContain("Protocol  Fluid");
    expect(
      render(view([done, tool("two", "More", facts), text(answer)])),
    ).toContain("Result unavailable");
    expect(render(view([text(answer)]))).not.toContain("Fluid");
  });
  it("does not flash incomplete references or terminal controls", () => {
    expect(
      render(view([text("Hello {{out:one/")], { ms: undefined })),
    ).not.toContain("{{");
    const output = timeline(
      view([text("\x1b]52;c;dG9rZW4=\x07 {{asset:ETH}}\u202e")]),
      80,
      labels,
    );
    expect(output.lines.join("")).not.toMatch(/\x1b\]|\u202e/);
  });
  it("renders lists, charts, checked flow paths and trailing suggestions", () => {
    const turn = view([
      text(
        '### Positions\n\n- **{{wallet:w_14}}**\n\n~~~chart bar usd\nUSDC | 3.78\nETH | 1.34\n~~~\n\n~~~mermaid\nflowchart LR\nA["{{asset:ETH}}"] -->|Swap| B["{{asset:USDC}}"]\n~~~\n\n{{prompt:Breakdown|Show my breakdown}}',
      ),
    ]);
    const out = timeline(turn, 48, labels);
    expect(out.prompts).toEqual(["Breakdown|Show my breakdown"]);
    const screen = strip(out.lines.join("\n"));
    expect(screen).toContain("• Rabby");
    expect(screen).toContain("ETH ─ Swap → USDC");
    expect(screen).toContain("━");
    expect(screen).not.toMatch(/###|prompt:|{{/);
    expect(Math.max(...out.lines.map(visibleWidth))).toBeLessThanOrEqual(48);
    for (const body of [
      "~~~\n{{prompt:Bad}}\n~~~",
      "> {{prompt:Bad}}",
      "    {{prompt:Bad}}",
      "{{prompt:Bad|https://example.com}}",
      "{{prompt:Bad|hidden\u202etext}}",
    ]) {
      expect(timeline(view([text(body)]), 80, labels).prompts).toEqual([]);
    }
  });
  it("shows failed delegated runs with child activity without printing raw tool previews", () => {
    const events = [
      { type: "task_started", label: "Research" },
      {
        type: "task_activity",
        kind: "tool_call",
        child_seq: 1,
        tool_name: "Check",
        result_preview: "secret",
      },
      { type: "task_completed", status: "failed" },
    ].map((e) => ({ ...e, agent_id: "child", call_id: "task" }) as Event);
    const out = render(view(events));
    expect(out).toContain("✗ Research");
    expect(out).toContain("Check");
    expect(out).not.toContain("secret");
  });
  it("shows code tools as their own rows, never as an agent", () => {
    const code = (child_seq: number, extra: object) =>
      ({
        type: "task_activity",
        kind: "code",
        agent_id: "program",
        call_id: "run",
        parent_tool: "run_code",
        tool_name: "get_balance",
        step_index: 0,
        child_seq,
        display: {
          icon: "glyph:tool",
          title: { done: "Checked balance", running: "Checking balance" },
          chips: [],
        },
        ...extra,
      }) as unknown as Event;
    const out = render(view([code(1, {}), code(2, { ok: true })]));
    expect(out).toContain("Checked balance");
    expect(out).toContain("1 step");
    expect(out).not.toContain("Agent");
  });
  it("names the chain on historical amount details without a tool-specific mapper", () => {
    const chip = { kind: "amount", chain: "eip155:8453", label: "2 USDC" };
    const read = tool("archived", "Checked balances", {
      details: [
        { label: chip.chain, chip },
        { label: "Received", chip },
      ],
    });
    const out = render(view([read], { open: new Set(["archived"]) }));
    expect(out).toContain("Base  2 USDC");
    expect(out).toContain("Received  2 USDC");
  });
  it("names the network of every multichain balance from the host", () => {
    const read = tool("portfolio_read", "Checked balances", {
      chips: [{ kind: "count", of: "chains", n: 2, label: "2 chains" }],
      details: ["eip155:1", "eip155:8453"].map((chain) => ({
        label: "Balance",
        chip: { kind: "amount", chain, label: "2 USDC" },
      })),
    });
    const out = render(view([read], { open: new Set(["portfolio_read"]) }));
    expect(out).toContain("Ethereum  2 USDC");
    expect(out).toContain("Base  2 USDC");
  });
  it("keeps a filtered position list distinct from a portfolio overview", () => {
    const read = {
      ...tool("portfolio_read", "Checked positions", {
        details: [{ label: "Protocol", value: "Aave" }],
      }),
      result: {
        view: "positions",
        wallets: [{ wallet: "address", tokens: { valued: [] }, packages: [] }],
      },
    } as Event;
    const out = render(view([read], { open: new Set(["portfolio_read"]) }));
    expect(out).toContain("Checked positions");
    expect(out).toContain("Aave");
    expect(out).not.toContain("Checked holdings");
  });
  it("uses the historical portfolio snapshot for counts and suppresses raw details", () => {
    const read = {
      ...tool("portfolio_read", "Checked portfolio", {
        details: [{ label: "Address", value: "sensitive" }],
      }),
      result: {
        wallets: [
          {
            wallet: "address",
            tokens: {
              valued: [
                { group: "usd", symbol: "USDC", usd: 3 },
                { group: "eth", usd: 1 },
              ],
            },
            packages: [
              { package: "aomi/fluid", positions: [{ key: "p", usd: 1 }] },
            ],
          },
        ],
      },
    } as Event;
    const out = render(view([read], { open: new Set(["portfolio_read"]) }));
    expect(out).toMatch(/2 tokens.*1 position/);
    expect(out).not.toContain("sensitive");
  });
});
