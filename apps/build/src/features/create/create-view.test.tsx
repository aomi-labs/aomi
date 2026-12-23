import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { CreateView, DraftReview } from "./create-view";
vi.mock("./thread-observer", () => ({ CreateThreadObserver: () => null }));
const state = vi.hoisted(() => ({
  user: undefined as { id: string } | undefined,
  guest: false,
  publisherError: false,
  refetchPublisher: vi.fn(),
}));
vi.mock("@/components/control-plane/github-session-context", () => ({
  useGitHubSession: () => ({
    account: { signedIn: true, githubLogin: "alice" },
  }),
}));
vi.mock("@/features/packages/hooks", () => ({
  usePublisher: () => ({
    data: state.publisherError ? undefined : { publisher: "alice" },
    isError: state.publisherError,
    refetch: state.refetchPublisher,
  }),
}));
vi.mock("@/features/packages/client", () => ({ publishBundle: vi.fn() }));
vi.mock("@aomi-labs/widget/host-composition", () => ({
  AomiWalletKitProvider: ({ children }: { children: ReactNode }) => children,
  useAomiWalletKit: () => ({
    accountUser: state.user,
    accountGuest: state.guest,
    connect: vi.fn(),
  }),
  aomiButton: () => "",
  requestWalletPickerOpen: vi.fn(),
}));
vi.mock("@aomi-labs/widget/frame", () => ({
  AomiFrame: {
    Root: ({ children }: { children: ReactNode }) => children,
    Header: () => null,
    Composer: ({ sendDisabled }: { sendDisabled: boolean }) => (
      <button disabled={sendDisabled}>Send</button>
    ),
  },
}));
function show() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <CreateView />
    </QueryClientProvider>,
  );
}
it("requires an Aomi session even when GitHub is signed in", () => {
  state.user = undefined;
  show();
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Sign in to Aomi" }),
  ).toBeInTheDocument();
});
it("allows a signed-in Aomi account to compose", () => {
  state.user = { id: "account-1" };
  show();
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: "Open private workspace" }),
  );
  expect(screen.getByRole("button", { name: "Send" })).not.toBeDisabled();
});
it("does not allow a guest to create packages", () => {
  state.user = { id: "guest-1" };
  state.guest = true;
  show();
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
});

it("names the actual Manager publisher and publishes there instead of the draft placeholder", async () => {
  const { publishBundle } = await import("@/features/packages/client");
  vi.mocked(publishBundle).mockResolvedValue({ release: { number: 7 } });
  vi.spyOn(await import("./drafts"), "checkedBundle").mockResolvedValue(
    new Blob(["checked"]),
  );
  render(
    <DraftReview
      publisher="alice"
      draft={{
        id: "draft-1",
        revision: 2,
        draft: { publisher: "example", name: "lookup" },
        check_result: { status: "passed", digest: "sha256:checked" },
      }}
      onPublished={() => {}}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Publish alice/lookup revision 2" }),
  );
  await waitFor(() =>
    expect(publishBundle).toHaveBeenCalledWith(
      "alice/lookup",
      expect.any(Blob),
    ),
  );
});

it("shows an actionable publisher failure", () => {
  state.publisherError = true;
  show();
  fireEvent.click(screen.getByRole("button", { name: "Retry publisher" }));
  expect(state.refetchPublisher).toHaveBeenCalled();
  state.publisherError = false;
});
it("labels an unchecked revision accurately and prevents publication", () => {
  render(
    <DraftReview
      publisher="alice"
      draft={{
        id: "unchecked",
        check_result: { status: "unchecked" },
        revision: 1,
        draft: { publisher: "example", name: "lookup" },
      }}
      onPublished={() => {}}
    />,
  );
  expect(screen.getByText("Checks: not checked")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Publish alice/lookup revision 1" }),
  ).toBeDisabled();
});
