import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AgentGuide } from "./agent-guide";
import { Invite, OnboardingContext, type Onboarding } from "./onboarding";

vi.mock("@/wallet/picker/wallet-picker-context", () => ({
  useWalletPicker: () => ({ openPicker: vi.fn() }),
}));

const onAgentSetup = vi.fn();
const writeText = vi.fn(async (_: string) => {});
const onboarding: Onboarding = {
  suggestions: [],
  refresh: vi.fn(),
  onAdvance: vi.fn(),
  onInvite: vi.fn(),
  onAgentSetup,
};

beforeEach(() => {
  onAgentSetup.mockClear();
  writeText.mockClear();
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Page({
  question,
  ...invite
}: { question?: string } & Partial<Parameters<typeof Invite>[0]>) {
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages: question ? [{ role: "user", content: question }] : [],
    convertMessage: (message) => message,
    onNew: async () => {},
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <OnboardingContext.Provider value={onboarding}>
        <Invite inAgent onInvite={onboarding.onInvite} {...invite} />
      </OnboardingContext.Provider>
    </AssistantRuntimeProvider>
  );
}

const trigger = { name: "Use Aomi in your agent" };
async function open(question?: string) {
  render(<Page question={question} />);
  const button = screen.getByRole("button", trigger);
  button.focus();
  fireEvent.click(button);
  return { button, drawer: within(await screen.findByRole("dialog", trigger)) };
}

it("keeps to answers: an invite without one has no way into the drawer", () => {
  render(<Page inAgent={false} />);
  expect(screen.queryByRole("button", trigger)).toBeNull();
});

it("opens on Claude, moves with the arrow keys and gives focus back", async () => {
  const { button, drawer } = await open("Is BTC done?");
  const tab = (name: string) => drawer.getByRole("tab", { name });
  await waitFor(() => expect(tab("Claude")).toHaveFocus());
  expect(tab("Claude")).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(tab("Claude"), { key: "ArrowUp" });
  expect(tab("Another agent")).toHaveFocus();
  fireEvent.keyDown(tab("Another agent"), { key: "Home" });
  const product = drawer.getByRole("radio", { name: "Claude" });
  fireEvent.keyDown(product, { key: "ArrowRight" });
  expect(drawer.getByRole("radio", { name: "Claude Code" })).toBeChecked();
  expect(drawer.getByRole("radio", { name: "Claude Code" })).toHaveFocus();
  expect(drawer.getByRole("radio", { name: "MCP" })).toBeChecked();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(button).toHaveFocus();
});

it("offers Skill only to apps that can follow it, and starts each app on MCP", async () => {
  const { drawer } = await open("Is BTC done?");
  const skills: string[] = [];
  for (const name of ["Claude", "ChatGPT", "Cursor", "Grok", "Hermes"]) {
    fireEvent.click(drawer.getByRole("tab", { name }));
    const skill = drawer.queryByRole("radio", { name: "Skill" });
    if (!skill) continue;
    expect(skill).not.toBeChecked();
    fireEvent.click(skill);
    skills.push(name);
  }
  expect(skills).toEqual(["Cursor", "Hermes"]);
});

it("carries the question as plain text and never reports it", async () => {
  const question = `Is <img src=x onerror=alert(1)> "$(whoami)" safe? ${"long ".repeat(400)}end`;
  const { drawer } = await open(question);
  expect(drawer.getByText(`Ask Aomi: ${question}`)).toBeVisible();
  expect(document.querySelector("img[src='x']")).toBeNull();
  fireEvent.click(drawer.getByRole("button", { name: "Copy question" }));
  expect(writeText).toHaveBeenLastCalledWith(`Ask Aomi: ${question}`);

  fireEvent.click(drawer.getByRole("tab", { name: "ChatGPT" }));
  fireEvent.click(drawer.getByRole("button", { name: "use Codex" }));
  fireEvent.click(drawer.getByRole("button", { name: "Copy command" }));
  expect(writeText.mock.lastCall![0]).not.toContain("whoami");
  expect(await drawer.findByRole("status")).toHaveTextContent("Command copied");
  fireEvent.click(drawer.getByRole("radio", { name: "Skill" }));
  fireEvent.click(drawer.getByRole("button", { name: "Copy prompt" }));
  expect(writeText).toHaveBeenLastCalledWith(
    `Set up Aomi from https://aomi.dev/skill.md, then answer: ${question}`,
  );
  expect(onAgentSetup.mock.calls).toEqual([
    ["opened", { agent: "claude", route: "mcp" }],
    ["app", { agent: "chatgpt", route: "mcp" }],
    ["app", { agent: "codex", route: "mcp" }],
    ["action", { agent: "codex", route: "mcp" }],
    ["route", { agent: "codex", route: "skill" }],
    ["action", { agent: "codex", route: "skill" }],
  ]);
});

it("works without a question, and says when nothing was copied", async () => {
  const { drawer } = await open();
  expect(
    drawer.getByText("Ask Aomi: What can you help me with?"),
  ).toBeVisible();
  fireEvent.click(drawer.getByRole("tab", { name: "Hermes" }));
  fireEvent.click(drawer.getByRole("radio", { name: "Skill" }));
  expect(
    drawer.getByText("Set up Aomi from https://aomi.dev/skill.md."),
  ).toBeVisible();
  writeText.mockRejectedValueOnce(new Error("denied"));
  fireEvent.click(drawer.getByRole("button", { name: "Copy prompt" }));
  await waitFor(() =>
    expect(drawer.getByRole("status")).toHaveTextContent("Copy failed"),
  );
});

it("says nothing about a copy once the guest has moved on", async () => {
  const { drawer } = await open("Is BTC crowded?");
  let finish = () => {};
  writeText.mockReturnValueOnce(new Promise<void>((done) => (finish = done)));
  fireEvent.click(drawer.getByRole("tab", { name: "Hermes" }));
  fireEvent.click(drawer.getByRole("button", { name: "Copy command" }));
  fireEvent.click(drawer.getByRole("radio", { name: "Skill" }));
  fireEvent.click(drawer.getByRole("radio", { name: "MCP" }));
  await act(async () => finish());
  expect(drawer.getByRole("status")).toBeEmptyDOMElement();
});

it("opens from a host's link, without onboarding, and tells the host it closed", async () => {
  const onClose = vi.fn();
  function Linked({ open }: { open: boolean }) {
    const runtime = useExternalStoreRuntime<ThreadMessageLike>({
      messages: [],
      convertMessage: (message) => message,
      onNew: async () => {},
    });
    return (
      <AssistantRuntimeProvider runtime={runtime}>
        <AgentGuide open={open} onClose={onClose} />
      </AssistantRuntimeProvider>
    );
  }
  const view = render(<Linked open={false} />);
  expect(screen.queryByRole("dialog")).toBeNull();
  view.rerender(<Linked open />);
  const drawer = within(await screen.findByRole("dialog", trigger));
  expect(
    drawer.getByText("Ask Aomi: What can you help me with?"),
  ).toBeVisible();
  fireEvent.click(drawer.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledOnce();
  view.rerender(<Linked open={false} />);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
