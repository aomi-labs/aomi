import { expect, test, type Page } from "@playwright/test";

function previewUrl(name: "PORTAL_PREVIEW_URL" | "BUILD_PREVIEW_URL") {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value.replace(/\/+$/, "");
}

function failOnServerErrors(page: Page) {
  const failures: string[] = [];
  page.on("response", (response: { status(): number; url(): string }) => {
    if (response.status() >= 500)
      failures.push(`${response.status()} ${response.url()}`);
  });
  return failures;
}

test("anonymous Chat preview renders its primary shell", async ({ page }) => {
  const serverErrors = failOnServerErrors(page);
  await page.goto(previewUrl("PORTAL_PREVIEW_URL"), {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByTestId("portal-shell")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page).toHaveTitle(/Aomi/i);
  expect(serverErrors).toEqual([]);
});

test("anonymous Build Create preview requires GitHub sign-in", async ({
  page,
}) => {
  const serverErrors = failOnServerErrors(page);
  await page.goto(`${previewUrl("BUILD_PREVIEW_URL")}/create`, {
    waitUntil: "domcontentloaded",
  });
  await expect(
    page.getByRole("heading", { name: "Sign in to Aomi Build" }),
  ).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByRole("link", { name: "Continue with GitHub" }),
  ).toHaveAttribute("href", /\/api\/build\/auth\/github\/login/);
  await expect(
    page.getByText(
      "Publish packages and agents from your GitHub repositories.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Draft review" })).toHaveCount(
    0,
  );
  expect(serverErrors).toEqual([]);
});

for (const [oldPath, path] of [
  ["/providers", "/model-keys"],
  ["/integrations", "/channels"],
  ["/build", "/create"],
]) {
  test("Build redirects " + oldPath + " to " + path, async ({ request }) => {
    const origin = previewUrl("BUILD_PREVIEW_URL");
    const response = await request.get(origin + oldPath + "?tab=details", {
      maxRedirects: 0,
    });
    expect(response.status()).toBe(307);
    expect(new URL(response.headers().location!, origin).href).toBe(
      origin + path + "?tab=details",
    );
  });
}
