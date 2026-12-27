import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { CreateView, DraftReview } from "./create-view";
vi.mock("./thread-observer", () => ({
  builder: { agent: "aomi/builder" },
  CreateThreadObserver: ({
    onMaterialized,
  }: {
    onMaterialized: (id: string, title: string) => void;
  }) => (
    <button onClick={() => onMaterialized("remote-1", "New skill")}>
      Materialize
    </button>
  ),
}));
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
vi.mock("@aomi-labs/widget/host-composition", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@aomi-labs/widget/host-composition")
  >()),
  AomiWalletKitProvider: ({ children }: { children: ReactNode }) => children,
  useAomiWalletKit: () => ({
    accountUser: state.user,
    accountGuest: state.guest,
    connect: vi.fn(),
  }),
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
it("saves only a verified conversation while viewing all drafts", async () => {
  state.user = { id: "history-author" };
  const api = await import("./drafts");
  let verify!: () => void;
  const pending = new Promise<void>((resolve) => {
    verify = resolve;
  });
  const list = vi
    .spyOn(api, "listDrafts")
    .mockImplementation(async (thread) => {
      if (thread) await pending;
      return [];
    });
  const { readHistory } = await import("./thread-history");
  show();
  fireEvent.click(screen.getByText("Open private workspace"));
  fireEvent.click(screen.getByText("All my drafts"));
  fireEvent.click(screen.getByText("Materialize"));
  await waitFor(() =>
    expect(list).toHaveBeenCalledWith(
      "remote-1",
      expect.anything(),
      "history-author",
    ),
  );
  expect(readHistory("history-author").threads).toEqual([]);
  verify();
  await waitFor(() =>
    expect(readHistory("history-author").active).toBe("remote-1"),
  );
  expect(screen.getByText("Current conversation")).toBeVisible();
  const picker = screen.getByRole("button", { name: "Saved conversations" });
  expect(picker).toHaveTextContent("New skill");
  fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
  expect(readHistory("history-author").active).toBeUndefined();
  fireEvent.click(picker);
  fireEvent.click(
    await screen.findByRole("menuitemradio", { name: "New skill" }),
  );
  await waitFor(() =>
    expect(readHistory("history-author").active).toBe("remote-1"),
  );
  list.mockRestore();
});

it("does not allow a guest to create packages", () => {
  state.user = { id: "guest-1" };
  state.guest = true;
  show();
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
});

it("names the actual Manager publisher and publishes there instead of the draft placeholder", async () => {
  const { publishBundle } = await import("@/features/packages/client");
  vi.mocked(publishBundle).mockResolvedValue({
    release: { number: 7, digest: "sha256:checked" },
  });
  vi.spyOn(await import("./drafts"), "checkedBundle").mockResolvedValue(
    new Blob(["checked"]),
  );
  vi.spyOn(await import("./drafts"), "listDrafts").mockResolvedValue([
    {
      id: "draft-1",
      revision: 2,
      draft: { name: "lookup" },
      check_result: { status: "passed", digest: "sha256:checked" },
    },
  ]);
  render(
    <DraftReview
      owner="author"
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
      owner="author"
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

it("does not submit a revision superseded while downloading its bundle", async () => {
  const api = await import("./drafts");
  const { publishBundle } = await import("@/features/packages/client");
  vi.mocked(publishBundle).mockClear();
  vi.spyOn(api, "checkedBundle").mockResolvedValue(new Blob(["checked"]));
  const draft = {
    id: "d",
    thread_id: "t",
    revision: 2,
    draft: { name: "lookup" },
    check_result: { status: "passed" as const, digest: "sha256:checked" },
  };
  vi.spyOn(api, "listDrafts").mockResolvedValue([{ ...draft, revision: 3 }]);
  render(
    <DraftReview
      owner="account-1"
      publisher="alice"
      draft={draft}
      onPublished={() => {}}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Publish alice/lookup revision 2" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Draft changed");
  expect(publishBundle).not.toHaveBeenCalled();
});

it("cancels a pending publish when the reviewing account leaves", async () => {
  const api = await import("./drafts");
  const { publishBundle } = await import("@/features/packages/client");
  vi.mocked(publishBundle).mockClear();
  let finish!: (blob: Blob) => void;
  const download = new Promise<Blob>((resolve) => {
    finish = resolve;
  });
  vi.spyOn(api, "checkedBundle").mockReturnValue(download);
  const draft = {
    id: "d",
    revision: 2,
    draft: { name: "lookup" },
    check_result: { status: "passed" as const, digest: "sha256:checked" },
  };
  const view = render(
    <DraftReview
      owner="author"
      publisher="alice"
      draft={draft}
      onPublished={() => {}}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Publish alice/lookup revision 2" }),
  );
  view.unmount();
  finish(new Blob(["checked"]));
  await download;
  expect(publishBundle).not.toHaveBeenCalled();
});
