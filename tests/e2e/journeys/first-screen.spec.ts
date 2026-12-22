import { expect, test } from "../journey-fixture";

test("a newcomer sees what Aomi is and starts read-only with the cookie banner open", async ({
  widget,
}, testInfo) => {
  test.skip(testInfo.project.name.startsWith("embed"), "Portal's own copy");
  const { page } = widget;
  // The fixture answers the banner; a newcomer has not.
  await page.addInitScript(() =>
    localStorage.removeItem("aomi-cookie-consent"),
  );
  await page.reload();
  await expect(
    page.getByText("Aomi is an AI assistant for crypto."),
  ).toBeVisible();
  const decline = page.getByRole("button", { name: "Decline", exact: true });
  await expect(decline).toBeVisible();

  const prompts = [
    "What can you help me with, and which of it works without a wallet?",
    "Show what a public wallet address holds. Ask me for the address first.",
    "Explain a past transaction in plain words. Ask me for its hash and network first.",
    "What is a network fee, and why does it change?",
  ];
  // A trial click fails on anything off screen or covered by the banner.
  for (const name of prompts) {
    const suggestion = page.getByRole("button", { name, exact: true });
    await expect(suggestion).toBeInViewport({ ratio: 1 });
    await suggestion.click({ trial: true });
  }
  await expect(page.getByText("Swap 0.5 ETH to USDC")).toHaveCount(0);

  await page.screenshot({ path: testInfo.outputPath("first-screen.png") });
  await page.getByRole("button", { name: prompts[3], exact: true }).click();
  await expect(
    page.locator('[data-role="user"]').filter({ hasText: prompts[3] }),
  ).toBeVisible();
  const composer = page.getByRole("textbox").last();
  await expect(decline).toBeVisible();
  await composer.click({ trial: true });
  await expect(composer).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath("after-send.png") });
});
