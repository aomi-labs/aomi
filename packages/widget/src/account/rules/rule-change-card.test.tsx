import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RuleChangePanel } from "./rule-change-card";
import { changeOf, rulesOf } from "./test-fixtures";

const kit = vi.hoisted(() => ({
  signOutAccount: vi.fn(async () => undefined),
  disconnect: vi.fn(async () => undefined),
}));
vi.mock("@/wallet/context", () => ({ useAomiWalletKit: () => kit }));

let held: ReturnType<typeof changeOf>;
let answers: unknown[];
let respond: (method: string, path: string) => Response | undefined;
beforeEach(() => {
  held = changeOf();
  answers = [];
  respond = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "https://portal.test");
      const method = init?.method ?? "GET";
      if (method === "POST") answers.push(JSON.parse(String(init?.body)));
      return respond(method, url.pathname) ?? Response.json(held);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("RuleChangePanel", () => {
  const show = async () =>
    render(
      <RuleChangePanel
        client={
          (await import("@/account/transport")).createShellTransport().aomi
        }
        changeId="ch-1"
        onClose={vi.fn()}
      />,
    );
  const saved = () =>
    Response.json({ status: "applied", rules: rulesOf(), sign: [] });

  it("shows what the agent asks for in the server's words, and saves it", async () => {
    await show();
    const card = await screen.findByRole("region", {
      name: "Rule change for Trading",
    });
    expect(within(card).getByTestId("rule-change-row")).toHaveTextContent(
      "100 → 150 USDC a weekBase",
    );
    expect(within(card).getByText("Aave limit")).toBeVisible();
    // The same progress a trade has.
    for (const phase of ["Review", "Save", "Active"])
      expect(within(card).getAllByText(phase).length).toBeGreaterThan(0);
    expect(within(card).getByText("Trading")).toBeVisible();
    respond = (method) => (method === "POST" ? saved() : undefined);
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved")).toBeVisible();
    expect(answers).toEqual([{ answer: "approve" }]);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("rejects it", async () => {
    await show();
    respond = (method) => (method === "POST" ? saved() : undefined);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    expect(await screen.findByText("Rejected")).toBeVisible();
    expect(answers).toEqual([{ answer: "decline" }]);
  });

  it("reads the change again when it was answered elsewhere", async () => {
    await show();
    await screen.findByRole("button", { name: "Save" });
    held = changeOf({ state: "replaced" });
    respond = (method) =>
      method === "POST"
        ? Response.json({ error: "rule_change_not_open" }, { status: 409 })
        : undefined;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Replaced by a newer change")).toBeVisible();
  });

  it.each([
    ["applied", "Saved"],
    ["declined", "Rejected"],
    ["expired", "Expired"],
    ["replaced", "Replaced by a newer change"],
  ] as const)("shows a %s change as %s", async (state, title) => {
    held = changeOf({ state });
    await show();
    expect(await screen.findByText(title)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it("says when the change does not exist", async () => {
    respond = () =>
      Response.json({ error: "rule_change_not_found" }, { status: 404 });
    await show();
    expect(await screen.findByText("This change doesn’t exist")).toBeVisible();
  });

  it("offers to try again when it could not be read", async () => {
    let fail = true;
    respond = () =>
      fail ? Response.json({ error: "down" }, { status: 503 }) : undefined;
    await show();
    const again = await screen.findByRole("button", { name: "Try again" });
    fail = false;
    fireEvent.click(again);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save" })).toBeVisible(),
    );
  });
});
