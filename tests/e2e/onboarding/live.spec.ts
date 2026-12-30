import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { WidgetPage } from "../pom/widget";
import { installHostedWallet } from "../hosted-wallet-fixture";

// Intentionally separate from journey-fixture. These stories must never
// intercept, stub or replay model, identity or discovery traffic.
async function open(widget: WidgetPage) {
  const page = widget.page;
  await page.addInitScript(() =>
    localStorage.setItem("aomi-cookie-consent", "declined"),
  );
  await page.goto("/start");
  await widget.ready();
  await expect(widget.messageList).toHaveAttribute("data-page", "0", {
    timeout: 15_000,
  });
}
async function turn(widget: WidgetPage, prompt: string) {
  const before = await widget.messageList.getAttribute("data-page");
  const started = widget.page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/v1/agent/chat" &&
      r.request().method() === "POST",
  );
  await widget.submit(prompt);
  const response = await started;
  expect(response.status()).toBe(200);
  expect(response.request().postDataJSON().userState?.ext?.onboarding).toBe(
    true,
  );
  await expect(widget.messageList).toHaveAttribute(
    "data-page",
    String(Number(before) + 1),
  );
  const next = widget.page
    .getByRole("button", { name: /^(Continue|Next)$/ })
    .first();
  await expect
    .poll(
      async () =>
        (await next.isVisible()) ||
        ((await widget.stop.isHidden()) &&
          (await widget.replies.last().isVisible())),
    )
    .toBe(true);
  await expect(widget.messageList).not.toContainText("{{offer_sign_in}}");
}
const evalFile = process.env.ONBOARDING_EVAL_FILE;
if (evalFile) {
  const rows = JSON.parse(readFileSync(evalFile, "utf8")) as Array<{
    id: string;
    family: string;
    prompt: string;
    expectation: string;
  }>;
  for (const row of rows) {
    test(
      row.id + " · " + row.family,
      { annotation: { type: "rubric", description: row.expectation } },
      async ({ page }) => {
        const widget = new WidgetPage(page);
        await open(widget);
        await turn(widget, row.prompt);
      },
    );
  }
} else {
  test("Fresh market ideas and ETH price chart", async ({ page }) => {
    const widget = new WidgetPage(page);
    await open(widget);
    await expect(page.locator(".aomi-guided-headline")).toBeVisible();
    await widget.input.click();
    const more = page.getByRole("button", { name: "More questions" });
    const refresh = page.getByRole("button", { name: "New ideas" });
    await expect(async () => {
      if (await more.isVisible()) await more.click();
      await expect(refresh).toBeVisible({ timeout: 500 });
    }).toPass();
    await refresh.click();
    await turn(widget, "Chart ETH prices in USD for the last 30 days.");
    await expect(widget.replies.getByRole("slider")).toBeVisible();
  });
  test("Stablecoin yield comparison and clarification", async ({ page }) => {
    const widget = new WidgetPage(page);
    await open(widget);
    await turn(
      widget,
      "Compare lending yields for $5000 USDC on Base as a bar chart. Do not prepare a transaction.",
    );
    await widget.replies.getByRole("radio", { name: "Yearly USD" }).click();
    await turn(
      widget,
      "Help me narrow these down. Ask me to choose a withdrawal horizon before recommending a market.",
    );
    await expect(
      page.getByRole("button", { name: /^(Continue|Next)$/ }).first(),
    ).toBeVisible();
  });
  test("Public portfolio and token preview", async ({ page }) => {
    const address = process.env.ONBOARDING_PUBLIC_ADDRESS;
    test.skip(
      !address,
      "Set ONBOARDING_PUBLIC_ADDRESS to a public demo address holding several assets",
    );
    const widget = new WidgetPage(page);
    await open(widget);
    await turn(
      widget,
      `Show the token allocation of public address ${address} on Ethereum in a pie chart.`,
    );
    const slice = widget.replies.getByRole("listitem").first();
    await slice.hover();
    await expect(slice).toHaveAttribute("data-active", "true");
    await slice.getByRole("button").first().hover();
    await expect(
      page.getByRole("button", { name: "30d", exact: true }),
    ).toBeVisible();
  });
  test("Swap route and optional login", async ({ page }) => {
    const widget = new WidgetPage(page);
    await open(widget);
    await turn(
      widget,
      "Draw the current swap route for 1000 USDC to USDT on Base. Quote only.",
    );
    await expect(
      widget.replies.locator("[data-flow-path]").first(),
    ).toBeVisible();
    await turn(
      widget,
      "How can I sign in to connect my own wallet? Do not prepare anything.",
    );
    await widget.replies
      .locator('button:has(+ button:text-is("Keep exploring"))')
      .click();
    await expect(
      page.getByRole("dialog", { name: "Sign in to Aomi" }),
    ).toBeVisible();
  });
  test("Extended guest exploration and back navigation", async ({ page }) => {
    const widget = new WidgetPage(page);
    await open(widget);
    for (const prompt of [
      "What is ETH?",
      "How does Solana compare?",
      "What is gas?",
      "Why use Base?",
      "Explain bridging.",
      "What is USDC?",
    ]) {
      await turn(widget, prompt);
    }
    await page.locator("body").press("ArrowLeft");
    await expect(widget.messageList).toHaveAttribute("data-page", "5");
  });
  test.describe("Mobile", () => {
    test("Sign in and resume the same chat", async ({ page }) => {
      test.skip(
        !process.env.AOMI_HOSTED_E2E_EVM_PRIVATE_KEY,
        "Requires a dedicated empty staging wallet",
      );
      const wallet = await installHostedWallet(page, "evm");
      const widget = new WidgetPage(page);
      await open(widget);
      const prompt = "How do I sign in with my browser wallet?";
      await turn(widget, prompt);
      await widget.replies
        .locator('button:has(+ button:text-is("Keep exploring"))')
        .click();
      const verified = page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === "/api/auth/siwe/verify" &&
          r.request().method() === "POST",
      );
      await page
        .getByRole("dialog", { name: "Sign in to Aomi" })
        .getByRole("button", { name: /^MetaMask\b/ })
        .click();
      expect((await verified).status()).toBe(200);
      await expect(widget.messageList).not.toHaveAttribute("data-page", /\d+/);
      await expect(widget.userMessages).toHaveText(prompt);
      expect(wallet.signatureCount).toBe(1);
      expect(wallet.blocked).toEqual([]);
    });
  });
}
