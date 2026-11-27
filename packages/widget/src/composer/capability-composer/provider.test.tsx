import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testIds } from "@/test-ids";
import { CapabilityMentionInput } from "./input";
import {
  CapabilityComposerProvider,
  EditCapabilityComposerProvider,
  useCapabilityComposer,
} from "./provider";
import { requestCapabilityMention, type PickerItem } from "./model";
import type { DirectRoutingAgent } from "@/controls/routing";
import { AgentIndicator } from "@/controls/agent-indicator";
import { AppWindowIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";

const fixture = vi.hoisted(() => ({
  frame: {} as object,
  account: "acct-1",
  text: "",
  setText: vi.fn(),
  prepareGuestSession: vi.fn(async () => {}),
  items: [] as PickerItem[],
  runConfig: { custom: { preserved: "host setting" } } as {
    custom: Record<string, unknown>;
  },
  threadId: "thread-a",
  onSend: () => {},
  mode: "auto" as "auto" | "direct",
  defaultMode: "auto" as "auto" | "direct",
  directAgents: [{ agent: "aomi/main" }] as DirectRoutingAgent[],
  currentAgent: { agent: "aomi/main" } as DirectRoutingAgent,
  agentTag: undefined as undefined | { agent: string; agentId?: number },
  sent: [] as unknown[],
  getAuthorizedAgents: vi.fn(async () => []),
  onAgentModeSelect: vi.fn(),
  onAgentTargetSelect: vi.fn(),
}));
vi.mock("@assistant-ui/react", () => ({
  useComposerRuntime: () => runtime,
  unstable_useComposerInput: () => ({
    value: fixture.text,
    setText: fixture.setText,
    isDisabled: false,
  }),
}));
vi.mock("@aomi-labs/react", () => ({
  useChatView: () => null,
  useAomiDisplayCache: () => ({
    client: fixture.frame,
    scope: { account: { kind: "user", id: fixture.account } },
    aomi: { raw: { prepareGuestSession: fixture.prepareGuestSession } },
  }),
  useControl: () => fixture,
  useAuthEndpoints: () => ({
    state: {
      agentCards: [
        {
          agent_id: 7,
          agent: "aomi/main",
          display_name: "Basic",
          metadata: {},
        },
        {
          agent_id: 42,
          agent: "aomi/aave",
          display_name: "Aave",
          metadata: { source: "builtin" },
        },
        {
          agent_id: 43,
          agent: "aomi/research",
          display_name: "Research Agent",
          metadata: {},
        },
      ],
    },
  }),
  useThreadContext: () => ({
    currentThreadId: fixture.threadId,
    threadViewKey: fixture.threadId,
    getThreadMetadata: () => ({
      control: { agentMode: fixture.mode, ...fixture.currentAgent },
    }),
  }),
}));
vi.mock("./catalog", () => ({ useCapabilityCatalog: () => fixture.items }));
const runtime = {
  unstable_on: (_event: string, callback: () => void) => {
    fixture.onSend = callback;
    return () => {};
  },
  getState: () => ({ runConfig: fixture.runConfig }),
  // Model React-backed configuration: a setter cannot update the send
  // handler's configuration snapshot within the same event.
  setRunConfig: (next: typeof fixture.runConfig) => {
    queueMicrotask(() => {
      fixture.runConfig = next;
    });
  },
};
function Composer() {
  const composer = useCapabilityComposer();
  return (
    <>
      <AgentIndicator agent={composer.selectedAgent ?? undefined} />
      <button
        onClick={() =>
          composer.addMention({
            kind: "chain",
            id: "eip155:8453",
            key: "chain:eip155:8453",
            label: "Base",
          })
        }
      >
        Choose Base
      </button>
      <button onClick={() => composer.retainMentions(new Set())}>
        Remove Base
      </button>
      <button
        onClick={() =>
          composer.addMention({
            kind: "agent",
            id: "agent:2937773",
            key: "agent:cambrian",
            label: "Cambrian",
            agentName: "aomi/cambrian",
          })
        }
      >
        Choose Cambrian
      </button>
      <button
        onClick={() =>
          composer.addMention({
            kind: "package",
            id: "aomi/across",
            key: "package:aomi/across",
            label: "Across",
          })
        }
      >
        Choose Across
      </button>
      <button onClick={composer.openCapabilityPicker}>Open picker</button>
      <span data-testid="selections">
        {composer.mentions.map((item) => item.label).join(",")}
      </span>
      <button
        onClick={() => {
          fixture.sent.push(fixture.runConfig);
          fixture.onSend();
        }}
      >
        Send button
      </button>
      <form
        aria-label="Composer form"
        onSubmit={(event) => {
          composer.prepareSubmit(event);
          event.preventDefault();
          fixture.sent.push(fixture.runConfig);
        }}
      />
    </>
  );
}
function Harness() {
  return (
    <CapabilityComposerProvider
      routing={{
        targets: [
          { mode: "auto" },
          { mode: "direct", agents: fixture.directAgents },
        ],
        defaultMode: fixture.defaultMode,
      }}
      initialAgentTag={fixture.agentTag}
    >
      <Composer />
      <CapabilityMentionInput
        placeholder="Message"
        className="aui-composer-input overflow-x-hidden"
      />
    </CapabilityComposerProvider>
  );
}

beforeEach(() => {
  fixture.prepareGuestSession.mockReset().mockResolvedValue(undefined);
  fixture.runConfig = { custom: { preserved: "host setting" } };
  fixture.text = "";
  fixture.items = [];
  localStorage.clear();
  fixture.threadId = "thread-a";
  fixture.mode = "auto";
  fixture.defaultMode = "auto";
  fixture.directAgents = [{ agent: "aomi/main" }];
  fixture.currentAgent = { agent: "aomi/main" };
  fixture.agentTag = undefined;
  fixture.sent = [];
  fixture.onAgentModeSelect.mockClear();
  fixture.onAgentTargetSelect.mockClear();
});
afterEach(cleanup);

describe("composer session preparation", () => {
  it("prepares only after the first focus or typed interaction", () => {
    render(<Harness />);
    expect(fixture.prepareGuestSession).not.toHaveBeenCalled();
    const editor = screen.getByRole("textbox", { name: "Message input" });
    fireEvent.focus(editor);
    expect(fixture.prepareGuestSession).toHaveBeenCalledOnce();
    editor.textContent = "immediate message";
    fireEvent.input(editor);
    expect(fixture.prepareGuestSession).toHaveBeenCalledTimes(2);
    expect(fixture.setText).toHaveBeenCalledWith("immediate message");
  });
});

describe("capability configuration before send", () => {
  it.each(["button", "form"])(
    "prepares selected hints before the %s send event",
    async (kind) => {
      render(<Harness />);
      await act(async () => {
        fireEvent.click(screen.getByText("Choose Base"));
      });
      if (kind === "button") fireEvent.click(screen.getByText("Send button"));
      else
        fireEvent.submit(screen.getByRole("form", { name: "Composer form" }));
      expect(fixture.sent).toEqual([
        {
          custom: {
            preserved: "host setting",
            aomiCapabilityHints: {
              capabilities: [{ kind: "chain", id: "eip155:8453" }],
            },
          },
        },
      ]);
    },
  );
  it("removes hints when selection is empty or the host routes Direct", async () => {
    const view = render(<Harness />);
    await act(async () => {
      fireEvent.click(screen.getByText("Choose Base"));
    });
    await act(async () => {
      fireEvent.click(screen.getByText("Remove Base"));
    });
    expect(fixture.runConfig).toEqual({
      custom: { preserved: "host setting" },
    });
    await act(async () => {
      fireEvent.click(screen.getByText("Choose Base"));
    });
    fixture.defaultMode = "direct";
    await act(async () => {
      view.rerender(<Harness />);
    });
    expect(fixture.runConfig).toEqual({
      custom: { preserved: "host setting" },
    });
  });
});

describe("host-owned routing", () => {
  it("returns a chat with a stored Direct mode to the host's Auto default", async () => {
    fixture.mode = "direct";
    render(<Harness />);
    await act(async () => {});
    expect(fixture.onAgentModeSelect).toHaveBeenCalledWith("auto", {
      persist: false,
    });
  });

  it("pins the host's Direct agent silently", async () => {
    fixture.defaultMode = "direct";
    render(<Harness />);
    await act(async () => {});
    expect(fixture.onAgentTargetSelect).toHaveBeenCalledWith(
      { agent: "aomi/main" },
      { persist: false },
    );
  });
});

describe("turn-scoped agent mentions", () => {
  it("sends an agent hint and clears it with the submitted message", async () => {
    render(<Harness />);
    await act(async () => {
      fireEvent.click(screen.getByText("Choose Cambrian"));
    });
    expect(fixture.runConfig.custom.aomiCapabilityHints).toMatchObject({
      capabilities: [
        { kind: "agent", id: "agent:2937773", agentName: "aomi/cambrian" },
      ],
    });
    await act(async () => {
      fireEvent.click(screen.getByText("Send button"));
    });
    expect(fixture.sent[0]).toMatchObject({
      custom: {
        aomiCapabilityHints: {
          capabilities: [{ kind: "agent", id: "agent:2937773" }],
        },
      },
    });
    expect(screen.getByTestId("selections")).toBeEmptyDOMElement();
    expect(fixture.runConfig.custom.aomiCapabilityHints).toBeUndefined();
    expect(localStorage.length).toBe(0);
  });
  it("does not restore an agent in another conversation or on remount", async () => {
    const view = render(<Harness />);
    await act(async () => {
      fireEvent.click(screen.getByText("Choose Cambrian"));
    });
    fixture.threadId = "thread-b";
    await act(async () => {
      view.rerender(<Harness />);
    });
    expect(screen.getByTestId("selections").textContent).toBe("");
    fixture.threadId = "thread-a";
    await act(async () => {
      view.rerender(<Harness />);
    });
    expect(screen.getByTestId("selections")).toBeEmptyDOMElement();
    view.unmount();
    render(<Harness />);
    expect(screen.getByTestId("selections")).toBeEmptyDOMElement();
  });
});

it("inserts an agent inline at the caret and removes it with Backspace", async () => {
  fixture.items = [
    {
      kind: "agent",
      id: "agent:2937773",
      key: "agent:cambrian",
      label: "Cambrian",
      searchText: "Cambrian",
      Icon: () => <span aria-hidden="true" />,
    },
  ];
  render(<Harness />);
  const editor = screen.getByRole("textbox", { name: "Message input" });
  editor.textContent = "Ask @cam to swap";
  const text = editor.firstChild as Text;
  const range = document.createRange();
  range.setStart(text, 8);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  await act(async () => fireEvent.input(editor));
  fireEvent.click(screen.getByRole("option", { name: /Cambrian/ }));

  const mention = editor.querySelector<HTMLElement>("[data-capability-key]");
  expect(mention?.dataset.capabilityKind).toBe("agent");
  expect(editor.textContent).toContain("Ask Cambrian to swap");
  expect(editor.firstChild?.textContent).toBe("Ask ");
  expect(fixture.setText).toHaveBeenLastCalledWith("Ask ▦ Cambrian to swap");
  expect(screen.queryByRole("button", { name: "Remove Cambrian" })).toBeNull();

  const trailing = mention?.nextSibling as Text;
  const afterMention = document.createRange();
  afterMention.setStart(trailing, 1);
  afterMention.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(afterMention);
  await act(async () => fireEvent.keyDown(editor, { key: "Backspace" }));
  expect(editor.querySelector("[data-capability-key]")).toBeNull();
  expect(fixture.runConfig.custom.aomiCapabilityHints).toBeUndefined();
});

it("inserts a toolbar-picked agent at the current caret, not ahead of the draft", async () => {
  fixture.items = [
    {
      kind: "agent",
      id: "agent:2937773",
      key: "agent:cambrian",
      label: "Cambrian",
      searchText: "Cambrian",
      Icon: () => <span aria-hidden="true" />,
    },
  ];
  render(<Harness />);
  const editor = screen.getByRole("textbox", { name: "Message input" });
  editor.textContent = "Ask to swap";
  const range = document.createRange();
  range.setStart(editor.firstChild!, 4);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  await act(async () => fireEvent.input(editor));
  fireEvent.click(screen.getByText("Open picker"));
  fireEvent.click(screen.getByRole("option", { name: /Cambrian/ }));

  expect(editor.firstChild?.textContent).toBe("Ask ");
  expect(editor.textContent).toBe("Ask Cambrian to swap");
  expect(fixture.setText).toHaveBeenLastCalledWith("Ask ▦ Cambrian to swap");
  expect(screen.getByTestId("selections")).toHaveTextContent("Cambrian");
});

it("clears agent and package mentions together after send", async () => {
  fixture.text = "▣ Across hello";
  const view = render(<Harness />);
  await act(async () => {
    fireEvent.click(screen.getByText("Choose Cambrian"));
    fireEvent.click(screen.getByText("Choose Across"));
  });
  expect(screen.getByTestId("selections").textContent).toBe("Cambrian,Across");
  await act(async () => {
    fireEvent.click(screen.getByText("Send button"));
  });
  fixture.text = "";
  await act(async () => {
    view.rerender(<Harness />);
  });
  expect(screen.getByTestId("selections")).toBeEmptyDOMElement();
  expect(fixture.runConfig.custom.aomiCapabilityHints).toBeUndefined();
});

it("mounts the picker outside the composer overflow boundary", async () => {
  render(<Harness />);
  await act(async () => {
    fireEvent.click(screen.getByText("Open picker"));
  });

  const listbox = screen.getByRole("listbox", {
    name: "Search agents, packages, chains and wallets",
  });
  expect(listbox.closest(".overflow-x-hidden")).toBeNull();
});

it("tags a package from the Packages group and sends its id", async () => {
  fixture.items = [
    {
      kind: "package",
      id: "aomi/defillama",
      key: "package:aomi/defillama",
      label: "DefiLlama",
      description: "Token prices and TVL",
      searchText: "aomi/defillama Token prices and TVL",
      Icon: () => <span aria-hidden="true" />,
    },
  ];
  render(<Harness />);
  await act(async () => {
    fireEvent.click(screen.getByText("Open picker"));
  });
  const packages = screen.getByRole("region", { name: "Packages" });
  expect(packages).toHaveTextContent("DefiLlama");
  expect(screen.queryByRole("region", { name: "Skills" })).toBeNull();
  const option = screen.getByRole("option", { name: /DefiLlama/ });
  expect(option).toHaveTextContent("Package");
  expect(
    screen.getByText("Type to search agents, packages, chains and wallets"),
  ).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(option);
  });

  expect(fixture.setText).toHaveBeenLastCalledWith("▣ DefiLlama ");
  expect(fixture.runConfig.custom.aomiCapabilityHints).toEqual({
    capabilities: [{ kind: "package", id: "aomi/defillama" }],
  });
});

it("tags a wallet from the picker with its w_N id and name", async () => {
  fixture.items = [
    {
      kind: "chain",
      id: "eip155:8453",
      key: "chain:eip155:8453",
      label: "Base",
      searchText: "Base",
      Icon: () => <span aria-hidden="true" />,
    },
    {
      kind: "wallet",
      id: "w_12",
      key: "wallet:w_12",
      label: "Trading",
      description: "0x1234…5678 · Agent wallet",
      searchText: "Trading 0x1234",
      Icon: () => <span aria-hidden="true" />,
    },
  ];
  render(<Harness />);
  await act(async () => {
    fireEvent.click(screen.getByText("Open picker"));
  });
  expect(screen.getByRole("region", { name: "Wallets" })).toHaveTextContent(
    "0x1234…5678 · Agent wallet",
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("option", { name: /Trading/ }));
  });

  expect(fixture.setText).toHaveBeenLastCalledWith("◈ Trading ");
  expect(screen.getByTestId("selections")).toHaveTextContent("Trading");
  expect(fixture.runConfig.custom.aomiCapabilityHints).toEqual({
    capabilities: [{ kind: "wallet", id: "w_12", label: "Trading" }],
  });
});

it("shows an edited message's tags as tags and sends only what is left", async () => {
  fixture.items = [
    {
      kind: "wallet",
      id: "w_12",
      key: "wallet:w_12",
      label: "Main",
      searchText: "Main",
      Icon: () => <span aria-hidden="true" />,
    },
  ];
  fixture.text = "swap 0.02 usdc to weth ◈ Main on base";
  render(
    <CapabilityComposerProvider>
      <EditCapabilityComposerProvider>
        <CapabilityMentionInput
          placeholder=""
          ariaLabel="Edit message"
          testId={testIds.editComposerInput}
          className="aui-edit-composer-input"
        />
      </EditCapabilityComposerProvider>
    </CapabilityComposerProvider>,
  );
  await act(async () => {});

  const editor = screen.getByTestId(testIds.editComposerInput);
  expect(editor).toHaveTextContent("swap 0.02 usdc to weth Main on base");
  expect(editor.querySelector('[data-capability-key="wallet:w_12"]')).not.toBe(
    null,
  );
  expect(fixture.runConfig.custom.aomiCapabilityHints).toEqual({
    capabilities: [{ kind: "wallet", id: "w_12", label: "Main" }],
  });

  await act(async () => {
    editor.querySelector("[data-capability-key]")!.remove();
    fireEvent.input(editor);
  });
  expect(fixture.runConfig.custom.aomiCapabilityHints).toEqual({
    capabilities: [],
  });
});

it("pre-tags a host-requested agent once, like a + picker choice", async () => {
  fixture.items = [
    {
      kind: "agent",
      id: "agent:2937773",
      key: "agent:agent:2937773",
      label: "Cambrian",
      agentName: "aomi/cambrian",
      searchText: "Cambrian",
      Icon: () => <span aria-hidden="true" />,
    },
  ];
  fixture.agentTag = { agent: "aomi/cambrian" };
  const view = render(<Harness />);
  await act(async () => {});

  const editor = screen.getByRole("textbox", { name: "Message input" });
  expect(editor.querySelectorAll("[data-capability-key]")).toHaveLength(1);
  expect(screen.getByTestId("selections")).toHaveTextContent("Cambrian");
  expect(fixture.prepareGuestSession).not.toHaveBeenCalled();
  expect(fixture.runConfig.custom.aomiCapabilityHints).toMatchObject({
    capabilities: [{ kind: "agent", id: "agent:2937773" }],
  });

  await act(async () => {
    view.rerender(<Harness />);
  });
  expect(editor.querySelectorAll("[data-capability-key]")).toHaveLength(1);
});

describe("the Library's Use in chat", () => {
  const aave: PickerItem = {
    kind: "package",
    id: "aomi/aave",
    key: "package:aomi/aave",
    label: "Aave",
    searchText: "Aave",
    Icon: () => <span aria-hidden="true" />,
  };
  const editor = () => screen.getByRole("textbox", { name: "Message input" });
  const tags = () => editor().querySelectorAll("[data-capability-key]");
  const use = (frame: object | undefined = fixture.frame) =>
    act(async () =>
      requestCapabilityMention({ kind: "package", id: aave.id }, frame),
    );

  it("tags the package after the draft and takes the focus, once", async () => {
    fixture.text = "Supply 5 USDC on";
    fixture.items = [aave];
    render(<Harness />);
    await use();
    expect(editor().textContent).toBe("Supply 5 USDC on Aave ");
    expect(editor()).toHaveFocus();
    expect(fixture.runConfig.custom.aomiCapabilityHints).toMatchObject({
      capabilities: [{ kind: "package", id: "aomi/aave" }],
    });

    act(() => editor().blur());
    await use();
    expect(tags()).toHaveLength(1);
    expect(editor()).toHaveFocus();
  });

  it("waits for a package the catalog is still reading", async () => {
    const view = render(<Harness />);
    await use();
    expect(tags()).toHaveLength(0);
    fixture.items = [aave];
    await act(async () => view.rerender(<Harness />));
    expect(tags()).toHaveLength(1);
  });

  it.each([
    ["account", () => (fixture.account = "acct-2")],
    ["chat", () => (fixture.threadId = "thread-b")],
  ])("drops a waiting request when the %s changes", async (_what, change) => {
    const before = { ...fixture };
    const view = render(<Harness />);
    await use();
    // Ends for good, also when the first one comes back.
    change();
    await act(async () => view.rerender(<Harness />));
    fixture.account = before.account;
    fixture.threadId = before.threadId;
    fixture.items = [aave];
    await act(async () => view.rerender(<Harness />));
    expect(tags()).toHaveLength(0);
    await use();
    expect(tags()).toHaveLength(1);
  });

  it("leaves another frame's composer and an open edit box alone", async () => {
    fixture.items = [aave];
    render(
      <CapabilityComposerProvider>
        <EditCapabilityComposerProvider>
          <CapabilityMentionInput
            placeholder="Edit"
            className=""
            ariaLabel="Edit message"
          />
        </EditCapabilityComposerProvider>
        <CapabilityMentionInput placeholder="Message" className="" />
      </CapabilityComposerProvider>,
    );
    await use({});
    expect(tags()).toHaveLength(0);
    act(() =>
      requestCapabilityMention({ kind: "package", id: aave.id }, undefined),
    );
    expect(tags()).toHaveLength(0);
    await use();
    expect(tags()).toHaveLength(1);
    expect(screen.getByLabelText("Edit message").textContent).toBe("");
  });

  it("only focuses a Direct chat, which has no tags", async () => {
    fixture.defaultMode = "direct";
    fixture.mode = "direct";
    fixture.items = [aave];
    render(<Harness />);
    await use();
    expect(tags()).toHaveLength(0);
    expect(editor()).toHaveFocus();
  });
});

describe("selected agent context", () => {
  it("hides allowed Direct agents under Auto, even with a stored Direct target", () => {
    fixture.mode = "direct";
    fixture.currentAgent = { agent: "aomi/aave" };
    fixture.directAgents = [{ agent: "aomi/main" }, { agent: "aomi/aave" }];
    render(<Harness />);
    expect(screen.queryByTestId(testIds.composerSelectedAgent)).toBeNull();
  });

  it("shows the active Direct agent rather than the first allowed agent", () => {
    fixture.mode = "direct";
    fixture.defaultMode = "direct";
    fixture.currentAgent = { agent: "aomi/aave" };
    fixture.directAgents = [{ agent: "aomi/main" }, { agent: "aomi/aave" }];
    render(<Harness />);
    const indicator = screen.getByLabelText("Selected agent: Aave");
    expect(indicator).toHaveTextContent(/^Aave$/);
    expect(hasIcon(indicator.querySelector("svg"), AppWindowIcon)).toBe(true);
    expect(fixture.onAgentTargetSelect).not.toHaveBeenCalled();
  });

  it("updates the configured Direct agent and clears it on an Auto transition", () => {
    fixture.defaultMode = "direct";
    fixture.directAgents = [{ agent: "aomi/aave" }];
    const view = render(<Harness />);
    expect(screen.getByLabelText("Selected agent: Aave")).toBeVisible();
    fixture.directAgents = [{ agent: "aomi/research" }];
    view.rerender(<Harness />);
    expect(
      screen.getByLabelText("Selected agent: Research Agent"),
    ).toBeVisible();
    expect(screen.queryByLabelText("Selected agent: Aave")).toBeNull();
    fixture.defaultMode = "auto";
    view.rerender(<Harness />);
    expect(screen.queryByTestId(testIds.composerSelectedAgent)).toBeNull();
  });

  it("preserves an explicit Portal tag in Auto and follows host tag changes", () => {
    fixture.agentTag = { agent: "aomi/aave" };
    const view = render(<Harness />);
    expect(screen.getByLabelText("Selected agent: Aave")).toBeVisible();
    fixture.agentTag = { agent: "aomi/research" };
    view.rerender(<Harness />);
    expect(
      screen.getByLabelText("Selected agent: Research Agent"),
    ).toBeVisible();
    expect(screen.queryByLabelText("Selected agent: Aave")).toBeNull();
    fixture.agentTag = undefined;
    view.rerender(<Harness />);
    expect(screen.queryByTestId(testIds.composerSelectedAgent)).toBeNull();
  });

  it("gives the explicit host tag precedence over a Direct target", () => {
    fixture.defaultMode = "direct";
    fixture.agentTag = { agent: "aomi/research" };
    render(<Harness />);
    expect(
      screen.getByLabelText("Selected agent: Research Agent"),
    ).toBeVisible();
    expect(screen.queryByLabelText("Selected agent: Basic")).toBeNull();
  });
});
