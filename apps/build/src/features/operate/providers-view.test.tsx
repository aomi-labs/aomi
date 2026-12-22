import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ProvidersView } from "./providers-view";

vi.mock("@/components/control-plane/github-session-context", () => ({
  useGitHubSession: () => ({
    account: { signedIn: true, githubLogin: "builder" },
  }),
}));
vi.mock("@/features/operate/client", () => ({
  modelKeysFetch: async () => ({
    agents: [],
    keys: [
      {
        id: 1,
        provider: "openai",
        label: "Sample",
        keyPrefix: "test",
        agentIds: [42],
        createdAt: 1,
        updatedAt: 1,
      },
    ],
  }),
}));

it("surfaces missing grant targets and cancels coverage and removal together", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProvidersView />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("0 assigned · 1 unresolved"));
  const removeGrant = screen.getByRole("checkbox", { name: /#42/ });
  const models = screen.getByLabelText("Sponsored models");
  expect(removeGrant).not.toBeChecked();
  fireEvent.change(models, { target: { value: "openai:sample" } });
  expect(screen.getByText("Save")).toBeDisabled();
  fireEvent.click(removeGrant);
  expect(screen.getByText("Save")).toBeEnabled();
  fireEvent.click(screen.getByText("Cancel"));
  expect(removeGrant).not.toBeChecked();
  expect(models).toHaveValue("*");
  expect(screen.queryByText("Save")).toBeNull();
});

it("checks the saved key by id without resending its contents", async () => {
  const check = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ verified: true, funded: false }));
  try {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProvidersView />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByText("0 assigned · 1 unresolved"));
    fireEvent.click(screen.getByRole("button", { name: "Test key" }));
    expect(
      await screen.findByText("Provider accepted this credential."),
    ).toBeInTheDocument();
    expect(check).toHaveBeenCalledWith(
      "/api/build/operate/model-keys/test",
      expect.objectContaining({ body: '{"keyId":1}' }),
    );
  } finally {
    check.mockRestore();
  }
});
