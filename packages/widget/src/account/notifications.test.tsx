import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AomiSubscription } from "@aomi-labs/client";
import { Notifications } from "./notifications";
import { ApprovalAuthorityContext } from "@/commit/approval-authority";
import { AccountOverviewFixture } from "@/test/account-overview-fixture";

const official = {
  connection_key: "telegram:42",
  bot_username: "watch_bot",
  label: null,
  official: true,
  reachable: true,
  default_level: "all",
};
const other = {
  ...official,
  connection_key: "telegram:99",
  bot_username: "desk_bot",
  label: "My desk",
  official: false,
  default_level: "off",
};

function setup(
  patch?: (cell: AomiSubscription) => Promise<Response>,
  channels = [other, official],
) {
  const subscriptions: AomiSubscription[] = [];
  const writes: AomiSubscription[] = [];
  const read = () => Response.json({ channels, subscriptions });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url, "https://portal.test").pathname;
      if (init.method === "PATCH") {
        expect(path).toBe("/v1/account/notifications");
        expect(new Headers(init.headers).get("X-Aomi-CSRF")).toBe("1");
        const change = JSON.parse(String(init.body));
        writes.push(change);
        if (patch) return patch(change);
        subscriptions.push(change);
      }
      if (path === "/v1/account/notifications") return read();
      if (path === "/v1/account/workflows")
        return Response.json({
          workflows: [
            { id: "w", name: "Watch" },
            { id: "r", name: "Report" },
          ],
          runs: [],
        });
      if (path === "/v1/account/connections")
        return Response.json({ connections: [] });
      throw Error(path);
    }),
  );
  return { writes, subscriptions, read };
}
afterEach(() => vi.unstubAllGlobals());
const open = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name: "Show " + name }));
const choice = (bot: string, name: string) =>
  within(screen.getByRole("radiogroup", { name: "Watch · @" + bot })).getByRole(
    "radio",
    { name },
  );
const selected = (bot: string, name: string) =>
  expect(choice(bot, name)).toHaveAttribute("aria-checked", "true");
it("edits the same pair in either view, keeping explicit Off and other channels separate", async () => {
  const { writes } = setup();
  render(<Notifications />, { wrapper: AccountOverviewFixture });
  await open("Watch");
  selected("watch_bot", "All");
  selected("desk_bot", "Off");
  expect(screen.getAllByRole("radiogroup")[1]).toHaveAccessibleName(
    "Watch · @watch_bot",
  );
  fireEvent.click(choice("watch_bot", "Off"));
  await waitFor(() => selected("watch_bot", "Off"));
  fireEvent.click(screen.getByRole("radio", { name: "By channel" }));
  await open("My desk · @desk_bot");
  fireEvent.click(choice("desk_bot", "Action needed"));
  await waitFor(() => selected("desk_bot", "Action needed"));
  fireEvent.click(screen.getByRole("radio", { name: "By workflow" }));
  await open("Watch");
  selected("desk_bot", "Action needed");
  selected("watch_bot", "Off");
  expect(writes).toEqual([
    { workflow_id: "w", connection_key: "telegram:42", level: "off" },
    { workflow_id: "w", connection_key: "telegram:99", level: "approvals" },
  ]);
});
it("distinguishes channels with identical names by handle", async () => {
  setup(undefined, [other, { ...official, label: other.label }]);
  render(<Notifications />);
  fireEvent.click(await screen.findByRole("radio", { name: "By channel" }));
  await open("My desk · @watch_bot");
  selected("watch_bot", "All");
  await open("My desk · @desk_bot");
  selected("desk_bot", "Off");
});
it("ignores an older PATCH snapshot that arrives after another channel saved", async () => {
  let finish!: (r: Response) => void;
  const { subscriptions, read, writes } = setup(async (change) => {
    subscriptions.push(change);
    const snapshot = read();
    if (writes.length === 1)
      await new Promise<Response>((resolve) => {
        finish = resolve;
      });
    return snapshot;
  });
  render(<Notifications />);
  await open("Watch");
  fireEvent.click(choice("watch_bot", "Off"));
  fireEvent.click(choice("desk_bot", "All"));
  await waitFor(() => selected("desk_bot", "All"));
  await act(async () => finish(read()));
  await waitFor(() => expect(choice("watch_bot", "Off")).toBeEnabled());
  selected("desk_bot", "All");
  selected("watch_bot", "Off");
});
it("opens the selected bot, keeps blocked channels off-only and refreshes on conflict", async () => {
  const channels = [{ ...official, reachable: false }];
  setup(async () => {
    channels.length = 0;
    return Response.json(
      { error: "notification_target_unavailable" },
      { status: 409 },
    );
  }, channels);
  render(<Notifications focus="telegram:42" />);
  await screen.findByText("Official");
  expect(choice("watch_bot", "Action needed")).toBeDisabled();
  expect(screen.getByRole("link", { name: /Open Telegram/ })).toHaveAttribute(
    "href",
    "https://t.me/watch_bot",
  );
  fireEvent.click(choice("watch_bot", "Off"));
  expect(await screen.findByText(/No Telegram channels/)).toBeVisible();
  expect(screen.getByText(/workflow or channel changed/)).toBeVisible();
});
it("never requests private destinations without portal authority", () => {
  setup();
  render(
    <ApprovalAuthorityContext.Provider value={false}>
      <Notifications />
    </ApprovalAuthorityContext.Provider>,
  );
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps the server level on a rejected save and exposes a retryable error", async () => {
  setup(async () => new Response(null, { status: 503 }));
  render(<Notifications />);
  await open("Watch");
  fireEvent.click(choice("desk_bot", "All"));
  expect(await screen.findByText(/Couldn’t save/)).toBeVisible();
  await waitFor(() => expect(choice("desk_bot", "All")).toBeEnabled());
  selected("desk_bot", "Off");
});
