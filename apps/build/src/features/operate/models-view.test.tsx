import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ModelsView } from "./models-view";

const state = vi.hoisted(() => ({ agentIds: [] as number[] }));
vi.mock("@/components/control-plane/github-session-context", () => ({
  useGitHubSession: () => ({
    account: { signedIn: true, githubLogin: "builder" },
  }),
}));
vi.mock("@/features/operate/client", () => ({
  modelKeysFetch: async () => ({
    agents: [
      { id: 7, slug: "builder/one", label: "One", ready: true },
      { id: 8, slug: "builder/two", label: "Two", ready: true },
    ],
    keys: [
      {
        id: 1,
        provider: "openai",
        label: "Sample",
        keyPrefix: "test",
        agentIds: state.agentIds,
        createdAt: 1,
        updatedAt: 1,
        usageByAgent: [
          {
            agentId: 7,
            inputTokens: 1000,
            outputTokens: 200,
            costCredits: 321,
            turns: 2,
          },
        ],
      },
    ],
  }),
}));

let request: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  state.agentIds = [7];
  request = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () =>
      Response.json({ verified: true, funded: false }),
    );
});
afterEach(() => request.mockRestore());

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ModelsView />
    </QueryClientProvider>,
  );
const body = (call: number) =>
  JSON.parse(String((request.mock.calls[call][1] as RequestInit).body));
const pick = async (name: string) => {
  fireEvent.click(
    await screen.findByRole("button", { name: "More for Sample" }),
  );
  fireEvent.click(await screen.findByRole("menuitem", { name }));
};

it("saves which agents a key pays for as they are tapped", async () => {
  show();
  const two = await screen.findByRole("checkbox", { name: "Two" });
  expect(screen.getByRole("checkbox", { name: "One" })).toBeChecked();
  expect(two).not.toBeChecked();
  fireEvent.click(two);
  expect(two).toBeChecked();
  await waitFor(() => expect(request).toHaveBeenCalled());
  expect(body(0)).toEqual({ keyId: 1, agentIds: [7, 8], modelIds: "*" });
});

it("asks to drop an agent that is gone before anything else changes", async () => {
  state.agentIds = [7, 42];
  show();
  expect(
    await screen.findByText(/still pays for 1 agent you no longer/),
  ).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "Two" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Remove it" }));
  await waitFor(() => expect(request).toHaveBeenCalled());
  expect(body(0)).toEqual({ keyId: 1, agentIds: [7], modelIds: "*" });
});

it("limits a key to the models that are listed", async () => {
  show();
  await pick("Models it pays for");
  const field = await screen.findByLabelText("Models it pays for");
  const save = screen.getByRole("button", { name: "Save" });
  fireEvent.change(field, { target: { value: "*, openai:a" } });
  expect(save).toBeDisabled();
  fireEvent.change(field, { target: { value: "openai:a, openai:b" } });
  fireEvent.click(save);
  await waitFor(() => expect(request).toHaveBeenCalled());
  expect(body(0)).toEqual({
    keyId: 1,
    agentIds: [7],
    modelIds: ["openai:a", "openai:b"],
  });
});

it("shows what each agent spent on the key", async () => {
  show();
  expect(await screen.findByText(/\$3\.21 so far/)).toBeInTheDocument();
  await pick("Usage");
  expect(await screen.findByText("Total")).toBeInTheDocument();
  expect(screen.getByText("This key")).toBeInTheDocument();
  expect(screen.getAllByText("$3.21")).toHaveLength(2);
});

it("tests the saved key by id without resending its contents", async () => {
  show();
  await pick("Test key");
  expect(await screen.findByText("The key works.")).toBeInTheDocument();
  expect(request).toHaveBeenCalledWith(
    "/api/build/operate/model-keys/test",
    expect.objectContaining({ body: '{"keyId":1}' }),
  );
});

it("adds a key to the provider picked in the header", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Add key" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Anthropic" }));
  fireEvent.change(await screen.findByLabelText("API key"), {
    target: { value: " sk-ant " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(request).toHaveBeenCalled());
  expect(body(0)).toEqual({ provider: "anthropic", key: "sk-ant" });
});
