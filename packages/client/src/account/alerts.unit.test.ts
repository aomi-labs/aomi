import { expect, it, vi } from "vitest";
import {
  AccountAlertsTransport,
  AccountNotificationsTransport,
} from "./alerts";

it("treats only a missing alerts endpoint as unavailable", async () => {
  const read = (status: number) =>
    new AccountAlertsTransport(async () => Response.json({}, { status })).get();
  expect(await read(404)).toMatchObject({ available: false, level: "off" });
  await expect(read(500)).rejects.toThrow();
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
