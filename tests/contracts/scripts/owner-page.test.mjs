// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";

const file = (name) => readFileSync(resolve("apps/owner-page", name), "utf8");
const EVM = "0x7a3F0000000000000000000000000000000091c2";
const SVM = "7Kp2111111111111111111111111111111119fQa";
const PICTURE = "data:image/png;base64,AA==";

const announce = (name, provider, icon = PICTURE) =>
  window.dispatchEvent(
    new CustomEvent("eip6963:announceProvider", {
      detail: { info: { uuid: name, name, icon }, provider },
    }),
  );
const solana = (name, connect) =>
  window.dispatchEvent(
    new CustomEvent("wallet-standard:register-wallet", {
      detail: ({ register }) =>
        register({
          name,
          icon: PICTURE,
          chains: ["solana:mainnet"],
          features: { "standard:connect": { connect } },
        }),
    }),
  );
const row = (name) => document.querySelector(`[data-wallet="${name}"]`);

beforeEach(() => {
  document.documentElement.innerHTML = file("index.html").replace(
    /<script[^>]*><\/script>/,
    "",
  );
  new Function(file("page.js"))();
});

it("loads nothing from anywhere else", () => {
  const all = ["index.html", "page.css", "page.js"].map(file).join("\n");
  expect(all).not.toMatch(/https?:|\/\/[a-z]|@import|url\(|fetch\(|XMLHttp/);
  expect(file("index.html")).toContain("default-src 'none'");
});

it("asks each wallet for its address and for nothing else", async () => {
  expect(document.body.textContent).toContain("No wallet in this browser.");
  const request = vi.fn(async () => [EVM]);
  announce("Rabby", { request });
  solana("Phantom", async () => ({
    accounts: [{ address: SVM, chains: ["solana:mainnet"] }],
  }));
  row("Rabby").querySelector("button").click();
  row("Phantom").querySelector("button").click();
  await vi.waitFor(() => {
    expect(row("Rabby").textContent).toBe("Rabby0x7a3F…91c2");
    expect(row("Phantom").textContent).toBe("Phantom7Kp211…9fQa");
  });
  expect(request.mock.calls).toEqual([[{ method: "eth_requestAccounts" }]]);
});

it("says so when a wallet refuses, and it can be asked again", async () => {
  announce("Rabby", { request: async () => Promise.reject(new Error("no")) });
  row("Rabby").querySelector("button").click();
  await vi.waitFor(() =>
    expect(document.getElementById("said").textContent).toBe(
      "Rabby did not connect.",
    ),
  );
  expect(row("Rabby").querySelector("button").disabled).toBe(false);
});

it("shows no picture that would have to be fetched", () => {
  announce("Tracker", { request: vi.fn() }, "https://example.com/a.png");
  expect(row("Tracker").querySelector("img")).toBeNull();
});

it("offers no signature it can't make", () => {
  expect(document.getElementById("end-access").disabled).toBe(true);
});
