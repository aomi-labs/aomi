import { expect, it, vi } from "vitest";
import {
  AccountAlertsTransport,
  AccountNotificationsTransport,
} from "./alerts";

const serve = (body: unknown, status = 200) => {
  const request = vi.fn(async () => Response.json(body, { status }));
  return { alerts: new AccountAlertsTransport(request), request };
};

it("offers no alerts where the server has none", async () => {
  const { alerts } = serve({ error: "not_found" }, 404);
  expect(await alerts.get()).toMatchObject({
    available: false,
    level: "off",
    wallets: [],
  });
  await expect(serve({}, 500).alerts.get()).rejects.toThrow();
});

it("sets the level", async () => {
  const state = {
    available: true,
    bot_username: "@aomi_bot",
    connection_key: "telegram:42",
    connected: true,
    reachable: false,
    level: "approvals",
    wallets: [
      { id: "w", name: "Trading", address: "0x1", approve_in: "telegram" },
    ],
  };
  const { alerts, request } = serve(state);
  expect(await alerts.setLevel("approvals")).toEqual({
    ...state,
    bot_username: "aomi_bot",
  });
  expect(request).toHaveBeenCalledWith(
    "PATCH",
    "/v1/account/alerts",
    expect.objectContaining({ body: { level: "approvals" } }),
  );
});

it("patches just one subscription and never forwards unrelated fields", async () => {
  const data = { channels: [], subscriptions: [] };
  const request = vi.fn(async () => Response.json(data));
  const notifications = new AccountNotificationsTransport(request);
  const cell = {
    connection_key: "telegram:99",
    workflow_id: "w",
    level: "off",
  } as const;
  expect(await notifications.get()).toEqual(data);
  expect(await notifications.setLevel({ ...cell, ...{ wallets: [] } })).toEqual(
    data,
  );
  expect(request).toHaveBeenCalledWith(
    "PATCH",
    "/v1/account/notifications",
    expect.objectContaining({ body: cell }),
  );
});
