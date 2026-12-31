import { expect, it, vi } from "vitest";
import { AccountAlertsTransport } from "./alerts";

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

it("sets the level and opens only a Telegram link", async () => {
  const state = {
    available: true,
    bot_username: "@aomi_bot",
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
  const url = "https://t.me/aomi_bot?start=alerts_x";
  expect(await serve({ url }).alerts.connectTelegram()).toEqual({ url });
  await expect(
    serve({ url: "https://evil.test" }).alerts.connectTelegram(),
  ).rejects.toThrow();
});
