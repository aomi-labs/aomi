import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

import { canDo, KeysView } from "./keys-view";

const createKey = vi.fn();

vi.mock("@/features/packages/client", async (original) => ({
  ...(await original<typeof import("@/features/packages/client")>()),
  fetchKeys: async () => ({ keys: [] }),
  createKey: (input: unknown) => createKey(input),
}));

vi.mock("@/features/packages/hooks", async (original) => ({
  ...(await original<typeof import("@/features/packages/hooks")>()),
  usePublisher: () => ({
    data: { publisher: "alice", agents: [], packages: [] },
  }),
}));

it("makes an observe key bound to the builder's publisher", async () => {
  createKey.mockResolvedValue({ id: 1, label: "ops", key: "aomi_key_x" });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <KeysView />
    </QueryClientProvider>,
  );

  fireEvent.click(await screen.findByRole("button", { name: "New key" }));
  fireEvent.change(await screen.findByLabelText("Key name"), {
    target: { value: "ops" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Allows/ }));
  fireEvent.click(
    await screen.findByRole("button", { name: /Observe agents/ }),
  );
  expect(screen.getByText(/statements of alice's agents/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Create key" }));

  await waitFor(() =>
    expect(createKey).toHaveBeenCalledWith({
      label: "ops",
      capabilities: ["publisher:observe"],
      publisher: "alice",
    }),
  );
  expect(await screen.findByText("aomi_key_x")).toBeInTheDocument();
  expect(screen.getByText(/It is not shown again/)).toBeInTheDocument();
});

it("says what a key can do in one line per subject", () => {
  const lines = (capabilities: string[], publisher: string | null = null) =>
    canDo({ capabilities, publisher }).map(
      ({ name, verbs }) => `${name}: ${verbs}`,
    );
  expect(
    lines(["package:publish", "agent:publish", "package:secrets"]),
  ).toEqual(["Packages: publish, set secrets", "Agents: publish"]);
  expect(lines(["publisher:observe"], "alice")).toEqual([
    "Agents: read only · alice",
  ]);
});
