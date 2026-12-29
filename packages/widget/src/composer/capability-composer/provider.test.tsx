import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appendCapabilityHints,
  extractCapabilityHints,
} from "@aomi-labs/client";
import type { PortfolioWalletInfo } from "@aomi-labs/client/trace";
import { testIds } from "@/test-ids";
import { CapabilityMentionInput } from "./input";
import { copySelection, registerMessageTag } from "./clipboard";
import {
  CapabilityComposerProvider,
  EditCapabilityComposerProvider,
  useCapabilityComposer,
} from "./provider";
import { requestCapabilityMention, type PickerItem } from "./model";
import { AgentIndicator } from "@/controls/agent-indicator";
import { PuzzlePieceIcon } from "@/icons/ui-icons";

const fixture = await vi.hoisted(async () => ({
  // The frame's display cache client: restored token marks query through it.
  frame: new (await import("@tanstack/react-query")).QueryClient() as object,
  account: "acct-1",
  scope: {
    get account() {
      return { kind: "user", id: fixture.account };
    },
  },
  wallets: [] as PortfolioWalletInfo[],
  text: "",
  setText: vi.fn(),
  prepareGuestSession: vi.fn(async () => {}),
  items: [] as PickerItem[],
  runConfig: { custom: { preserved: "host setting" } } as {
    custom: Record<string, unknown>;
  },
  threadId: "thread-a",
  onSend: () => {},
  agents: ["aomi/main"] as string[],
  defaultAgent: undefined as string | undefined,
  threadAgent: null as string | null,
  agentTag: undefined as undefined | { agent: string; agentId?: number },
  sent: [] as unknown[],
  getAuthorizedAgents: vi.fn(async () => []),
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
    scope: fixture.scope,
    aomi: {
      raw: {
        prepareGuestSession: fixture.prepareGuestSession,
        searchTokens: async () => ({ results: [] }),
      },
    },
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
      control: { agent: fixture.threadAgent },
    }),
  }),
}));
vi.mock("@/portfolio/portfolio-context", () => ({
  useOptionalPortfolio: () => ({ wallets: fixture.wallets }),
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
      <button onClick={() => composer.retainMentions([])}>Remove Base</button>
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
      routing={{ agents: fixture.agents, defaultAgent: fixture.defaultAgent }}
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
  fixture.wallets = [];
  fixture.account = "acct-1";
  localStorage.clear();
  fixture.threadId = "thread-a";
  fixture.agents = ["aomi/main"];
  fixture.defaultAgent = undefined;
  fixture.threadAgent = null;
  fixture.agentTag = undefined;
  fixture.sent = [];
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
  it("removes hints when selection is empty or the host routes to an agent", async () => {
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
    fixture.defaultAgent = "aomi/main";
    await act(async () => {
      view.rerender(<Harness />);
    });
    expect(fixture.runConfig).toEqual({
      custom: { preserved: "host setting" },
    });
  });
});

describe("host-owned routing", () => {
  it("returns a chat whose agent the host does not list to aomi/main", async () => {
    fixture.threadAgent = "aomi/aave";
    render(<Harness />);
    await act(async () => {});
    expect(fixture.onAgentTargetSelect).toHaveBeenCalledWith({});
  });

  it("routes a chat to the host's default agent silently", async () => {
    fixture.defaultAgent = "aomi/main";
    render(<Harness />);
    await act(async () => {});
    expect(fixture.onAgentTargetSelect).toHaveBeenCalledWith({
      agent: "aomi/main",
    });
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
    name: "Search agents, packages, networks and wallets",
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
  const packages = screen.getByRole("group", { name: "Packages" });
  expect(packages).toHaveTextContent("DefiLlama");
  expect(screen.queryByRole("group", { name: "Skills" })).toBeNull();
  const option = screen.getByRole("option", { name: /DefiLlama.*Package/ });
  expect(screen.getByText("Package")).toHaveClass("sr-only");
  expect(
    screen.getByText("Type to search agents, packages, networks and wallets"),
  ).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(option);
  });

  expect(fixture.setText).toHaveBeenLastCalledWith("▣ DefiLlama ");
  expect(fixture.runConfig.custom.aomiCapabilityHints).toEqual({
    capabilities: [{ kind: "package", id: "aomi/defillama" }],
  });
});

it("keeps a repeated @ selection available and removes only its last hint", async () => {
  fixture.items = [
    {
      kind: "chain",
      id: "eip155:8453",
      key: "chain:eip155:8453",
      label: "Base",
      searchText: "Base",
      Icon: () => null,
    },
  ];
  render(<Harness />);
  const editor = screen.getByRole("textbox", { name: "Message input" });
  for (let i = 0; i < 2; i++) {
    const trigger = document.createTextNode("@base");
    editor.append(trigger);
    window.getSelection()?.collapse(trigger, trigger.length);
    fireEvent.input(editor);
    await act(async () =>
      fireEvent.click(screen.getByRole("option", { name: /Base/ })),
    );
  }
  const tags = editor.querySelectorAll("[data-capability-key]");
  expect(tags).toHaveLength(2);
  tags[0]!.remove();
  await act(async () => fireEvent.input(editor));
  expect(fixture.runConfig.custom.aomiCapabilityHints).toEqual({
    capabilities: [{ kind: "chain", id: "eip155:8453" }],
  });
  tags[1]!.remove();
  await act(async () => fireEvent.input(editor));
  expect(fixture.runConfig.custom.aomiCapabilityHints).toBeUndefined();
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
  expect(screen.getByRole("group", { name: "Wallets" })).toHaveTextContent(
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

it("pastes a copied wallet into the selection and sends its real hint without styles", async () => {
  const wallet = {
    kind: "wallet" as const,
    id: "w_12",
    key: "wallet:w_12",
    label: "Rabby · 0x2858…7a7d",
    Icon: PuzzlePieceIcon,
    searchText: "Rabby",
  };
  fixture.items = [wallet];
  render(
    <>
      <div
        data-testid="bubble"
        onCopy={(event) => copySelection(event, fixture.scope)}
      >
        use{" "}
        <span
          data-message-tag=""
          ref={(node) => registerMessageTag(node, wallet)}
        >
          {wallet.label}
        </span>
      </div>
      <Harness />
    </>,
  );
  const fields = new Map<string, string>();
  const clipboardData = {
    types: ["text/plain", "text/html"],
    setData: (key: string, value: string) => fields.set(key, value),
    getData: (key: string) => fields.get(key) ?? "",
  };
  const bubble = screen.getByTestId("bubble");
  window.getSelection()!.selectAllChildren(bubble);
  fireEvent.copy(bubble, { clipboardData });
  expect(fields.get("text/plain")).toBe("use " + wallet.label);
  expect(fields.get("text/html")).not.toContain(wallet.id);
  const editor = screen.getByRole("textbox");
  editor.textContent = "please replace now";
  const range = document.createRange();
  range.setStart(editor.firstChild!, 7);
  range.setEnd(editor.firstChild!, 14);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  await act(async () => {
    fireEvent.paste(editor, { clipboardData });
  });
  expect(fixture.setText).toHaveBeenLastCalledWith(
    "please use ◈ " + wallet.label + " now",
  );
  expect(fixture.runConfig.custom.aomiCapabilityHints).toEqual({
    capabilities: [{ kind: "wallet", id: wallet.id, label: wallet.label }],
  });
  expect(editor.querySelector("[data-capability-key] svg")).not.toBeNull();

  // The same plain text with unrelated HTML must never recreate an identity.
  fields.set(
    "text/html",
    '<span data-capability-key="wallet:w_12" style="background:red">spoof</span>',
  );
  selection.selectAllChildren(editor);
  await act(async () => {
    fireEvent.paste(editor, { clipboardData });
  });
  expect(editor.textContent).toBe("use " + wallet.label);
  expect(editor.childElementCount).toBe(0);
  expect(fixture.runConfig.custom.aomiCapabilityHints).toBeUndefined();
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

it("restores a held token from the edited message without inferring who can sign", async () => {
  const deployment = "solana:mainnet-beta/native";
  const wallet = "53sn1RqNpVa9UtGvkBhsRqNJZSvBKnwDiLWzMS8ES3vh";
  fixture.text = "what do I hold in $SOL";
  render(
    <CapabilityComposerProvider>
      <EditCapabilityComposerProvider>
        <CapabilityMentionInput
          placeholder=""
          className=""
          originalHints={[
            {
              kind: "token",
              id: deployment,
              label: "SOL",
              holdings: [{ deployment, wallet }],
            },
          ]}
        />
      </EditCapabilityComposerProvider>
    </CapabilityComposerProvider>,
  );
  await act(async () => {});
  expect(fixture.runConfig.custom.aomiCapabilityHints).toMatchObject({
    capabilities: [
      {
        kind: "token",
        id: deployment,
        holdings: [{ deployment, wallet }],
      },
    ],
  });
});

it("restores both holders from a single grouped position chip on edit", async () => {
  const hints = ["first", "second"].map((address) => ({
    kind: "position" as const,
    id: "eip155:8453/pool/" + address,
    label: "Aave",
  }));
  fixture.text = "Review ◆ Aave";
  render(
    <CapabilityComposerProvider>
      <EditCapabilityComposerProvider>
        <CapabilityMentionInput
          placeholder=""
          className=""
          originalHints={hints}
        />
      </EditCapabilityComposerProvider>
    </CapabilityComposerProvider>,
  );
  await act(async () => {});
  expect(screen.getAllByLabelText("Position Aave")).toHaveLength(1);
  expect(fixture.runConfig.custom.aomiCapabilityHints).toEqual({
    capabilities: hints,
  });
});

it("keeps both position keys when two edited tags share a label", async () => {
  const hints = ["first", "second"].map((id) => ({
    kind: "position" as const,
    id,
    label: "Aave",
  }));
  fixture.text = "compare ◆ Aave and ◆ Aave";
  render(
    <CapabilityComposerProvider>
      <EditCapabilityComposerProvider>
        <CapabilityMentionInput
          placeholder=""
          className=""
          originalHints={hints}
        />
      </EditCapabilityComposerProvider>
    </CapabilityComposerProvider>,
  );
  await act(async () => {});
  expect(fixture.runConfig.custom.aomiCapabilityHints).toEqual({
    capabilities: hints,
  });
  expect(screen.getAllByLabelText("Position Aave")).toHaveLength(2);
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

  it("delivers a Workflow tag only to the new chat even before the catalog loads", async () => {
    const view = render(<Harness />);
    const id = "aomi/workflows";
    const tag = {
      ...aave,
      key: "package:" + id,
      id,
      label: "Workflow",
      searchText: id,
    };
    await act(async () =>
      requestCapabilityMention(
        {
          kind: "package",
          id,
          thread: "new-workflow-chat",
          tags: [tag],
          replace: true,
        },
        fixture.frame,
      ),
    );
    expect(tags()).toHaveLength(0);
    fixture.threadId = "new-workflow-chat";
    await act(async () => view.rerender(<Harness />));
    expect(editor().textContent).toBe("Workflow ");
    expect(tags()).toHaveLength(1);
    expect(fixture.runConfig.custom.aomiCapabilityHints).toMatchObject({
      capabilities: [{ kind: "package", id }],
    });
    expect(fixture.sent).toHaveLength(0);
  });

  it("keeps a waiting tag when the chat replaces its composer", async () => {
    const thread = fixture.threadId;
    fixture.items = [];
    const view = render(<Harness key="starting" />);
    await act(async () =>
      requestCapabilityMention(
        { kind: "package", id: aave.id, thread },
        fixture.frame,
      ),
    );
    await act(async () => view.rerender(<Harness key="started" />));
    expect(tags()).toHaveLength(0);
    fixture.items = [aave];
    await act(async () => view.rerender(<Harness key="started" />));
    expect(tags()).toHaveLength(1);
    await act(async () => view.rerender(<Harness key="later" />));
    expect(tags()).toHaveLength(0);
  });

  it("never gives a waiting tag to another account", async () => {
    const thread = fixture.threadId;
    fixture.items = [];
    const view = render(<Harness key="starting" />);
    await act(async () =>
      requestCapabilityMention(
        { kind: "package", id: aave.id, thread },
        fixture.frame,
      ),
    );
    fixture.account = "acct-2";
    fixture.items = [aave];
    await act(async () => view.rerender(<Harness key="started" />));
    expect(tags()).toHaveLength(0);
  });

  it("keeps the original position key when the wallet list changes", async () => {
    const address = "0x00000000000000000000000000000000000000aB";
    const id = `eip155:8453/aave/${address.toLowerCase()}`;
    const tag: PickerItem = {
      ...aave,
      kind: "position",
      key: `position:${id}`,
      id,
    };
    fixture.wallets = [
      {
        id: "other",
        addresses: ["0x1111111111111111111111111111111111111111"],
      },
      { id: "rabby", addresses: [address], walletIds: ["w_1"] },
    ];
    const view = render(<Harness />);
    const ask = (item: PickerItem) =>
      act(async () =>
        requestCapabilityMention(
          {
            kind: "position",
            id,
            tags: [item],
            thread: fixture.threadId,
            replace: true,
          },
          fixture.frame,
        ),
      );
    const prompt = () =>
      appendCapabilityHints(
        "Supply USDC",
        fixture.runConfig.custom.aomiCapabilityHints,
      );
    await ask(tag);
    const initial = prompt();
    expect(initial).toContain(id);
    expect(initial).not.toMatch(/watched|controlled|read-only/i);
    fixture.wallets = [];
    await act(async () => view.rerender(<Harness />));
    expect(prompt()).toBe(initial);
  });

  it.each(["position", "token"] as const)(
    "preserves repeated %s identities when labels collide",
    async (kind) => {
      const [first, second] = ["1", "8453"].map((chain) => {
        const id =
          kind === "token"
            ? `eip155:${chain}/native`
            : `eip155:${chain}/pool/holder`;
        return {
          ...aave,
          kind,
          id,
          key: `${kind}:${id}`,
          label: kind === "token" ? "ETH" : "Aave",
        };
      });
      const view = render(<Harness />);
      await act(async () =>
        requestCapabilityMention(
          {
            kind,
            id: first!.id,
            tags: [first!, first!, second!],
            replace: true,
          },
          fixture.frame,
        ),
      );
      const text = fixture.setText.mock.calls.at(-1)![0];
      const message = appendCapabilityHints(
        text,
        fixture.runConfig.custom.aomiCapabilityHints,
      );
      const hints = extractCapabilityHints(message);
      expect(hints.map((h) => h.id)).toEqual([first!.id, second!.id]);
      view.unmount();
      fixture.text = text;
      render(
        <CapabilityComposerProvider>
          <EditCapabilityComposerProvider>
            <CapabilityMentionInput
              placeholder=""
              className=""
              originalHints={hints}
            />
          </EditCapabilityComposerProvider>
        </CapabilityComposerProvider>,
      );
      const ids = () =>
        [...tags()].map((node) =>
          node
            .getAttribute("data-capability-key")
            ?.split(":")
            .slice(-2)
            .join(":"),
        );
      expect(ids()).toEqual([first!.id, first!.id, second!.id]);
      tags()[0]!.remove();
      await act(async () => fireEvent.input(editor()));
      expect(fixture.runConfig.custom.aomiCapabilityHints).toMatchObject({
        capabilities: [{ id: first!.id }, { id: second!.id }],
      });
    },
  );

  it("replaces a draft with all selected holdings and preserves the position package", async () => {
    fixture.text = "earlier draft";
    render(<Harness />);
    const selected: PickerItem[] = [
      {
        ...aave,
        kind: "token",
        id: "eip155:1/native",
        key: "token:eip155:1/native",
        label: "ETH",
        deployments: ["eip155:1/native"],
      },
      {
        ...aave,
        kind: "position",
        id: "position-key",
        key: "position:position-key",
        package: "aomi/aave",
      },
    ];
    await act(async () =>
      requestCapabilityMention(
        {
          kind: "token",
          id: selected[0]!.id,
          tags: selected,
          thread: fixture.threadId,
          replace: true,
        },
        fixture.frame,
      ),
    );
    expect(editor().textContent).toBe("ETH Aave ");
    expect(tags()).toHaveLength(2);
    expect(fixture.runConfig.custom.aomiCapabilityHints).toMatchObject({
      capabilities: [
        { kind: "token", id: "eip155:1/native" },
        {
          kind: "position",
          id: "position-key",
          package: "aomi/aave",
        },
      ],
    });
    expect(fixture.sent).toHaveLength(0);
  });

  it("appends each explicit package request and keeps just one hint", async () => {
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
    expect(tags()).toHaveLength(2);
    expect(editor()).toHaveFocus();
    expect(fixture.runConfig.custom.aomiCapabilityHints).toEqual({
      capabilities: [{ kind: "package", id: "aomi/aave" }],
    });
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

  it("only focuses a chat routed to an agent, which has no tags", async () => {
    fixture.defaultAgent = "aomi/main";
    fixture.threadAgent = "aomi/main";
    fixture.items = [aave];
    render(<Harness />);
    await use();
    expect(tags()).toHaveLength(0);
    expect(editor()).toHaveFocus();
  });
});

describe("selected agent context", () => {
  it("hides listed agents while the chat talks to aomi/main", () => {
    fixture.agents = ["aomi/main", "aomi/aave"];
    render(<Harness />);
    expect(screen.queryByTestId(testIds.composerSelectedAgent)).toBeNull();
    expect(fixture.onAgentTargetSelect).not.toHaveBeenCalled();
  });

  it("keeps a listed agent the thread picked, with no default", () => {
    fixture.agents = ["aomi/main", "aomi/aave"];
    fixture.threadAgent = "aomi/aave";
    render(<Harness />);
    expect(screen.getByLabelText("Selected agent: Aave")).toBeVisible();
    expect(fixture.onAgentTargetSelect).not.toHaveBeenCalled();
  });

  it("shows the thread's listed agent rather than the default", () => {
    fixture.defaultAgent = "aomi/main";
    fixture.threadAgent = "aomi/aave";
    fixture.agents = ["aomi/main", "aomi/aave"];
    render(<Harness />);
    const indicator = screen.getByLabelText("Selected agent: Aave");
    expect(indicator).toHaveTextContent(/^Aave$/);
    expect(
      indicator.querySelector("[data-identity=agent]"),
    ).toBeInTheDocument();
    expect(fixture.onAgentTargetSelect).not.toHaveBeenCalled();
  });

  it("follows the host's default agent and clears it when the default goes", () => {
    fixture.agents = [];
    fixture.defaultAgent = "aomi/aave";
    const view = render(<Harness />);
    expect(screen.getByLabelText("Selected agent: Aave")).toBeVisible();
    fixture.defaultAgent = "aomi/research";
    view.rerender(<Harness />);
    expect(
      screen.getByLabelText("Selected agent: Research Agent"),
    ).toBeVisible();
    expect(screen.queryByLabelText("Selected agent: Aave")).toBeNull();
    fixture.defaultAgent = undefined;
    view.rerender(<Harness />);
    expect(screen.queryByTestId(testIds.composerSelectedAgent)).toBeNull();
  });

  it("preserves an explicit Portal tag on aomi/main and follows host tag changes", () => {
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

  it("gives the explicit host tag precedence over a routed agent", () => {
    fixture.defaultAgent = "aomi/main";
    fixture.agentTag = { agent: "aomi/research" };
    render(<Harness />);
    expect(
      screen.getByLabelText("Selected agent: Research Agent"),
    ).toBeVisible();
    expect(screen.queryByLabelText("Selected agent: Basic")).toBeNull();
  });
});
