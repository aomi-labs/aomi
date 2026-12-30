import { expect, type Locator, type Page } from "@playwright/test";
import { testIds } from "../../packages/widget/src/test-ids";

async function open(
  control: Locator,
  clicks: { target: string; firstTry: boolean }[],
) {
  if ((await control.getAttribute("aria-expanded")) !== "false") return;
  await control.scrollIntoViewIfNeeded();
  // Explicitly hit a visible chip icon when one is present. During focus an
  // SVG may replace the path under the pointer before the button sees click.
  const position = await control.evaluate((button) => {
    const row = button.getBoundingClientRect();
    for (const mark of button.querySelectorAll(
      '[data-testid="trace-burst-chips"] svg',
    )) {
      const r = mark.getBoundingClientRect();
      if (r.width && r.height && r.left >= row.left && r.right <= row.right)
        return {
          x: r.left + r.width / 2 - row.left,
          y: r.top + r.height / 2 - row.top,
        };
    }
  });
  await control.click({ delay: 75, timeout: 5000, position });
  const firstTry = (await control.getAttribute("aria-expanded")) === "true";
  clicks.push({ target: position ? "chip-icon" : "center", firstTry });
  if (!firstTry) {
    // Capture the remaining evidence even when reproducing a lost click.
    const title = control.getByTestId("trace-burst-title");
    await ((await title.count()) ? title : control).click({ timeout: 5000 });
  }
  await expect(control).toHaveAttribute("aria-expanded", "true");
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
}

export async function inspectTrace(
  page: Page,
  save: (name: string) => string,
  pending: boolean,
  question?: string,
) {
  const trace = page.getByTestId(testIds.trace).last();
  const header = trace.locator(".aui-working-trace-header");
  const user = page.getByTestId(testIds.userMessage).last();
  await expect(page.getByTestId(testIds.composerInput)).toBeVisible();
  await expect(user).toBeVisible();
  await expect(header).toBeVisible();
  const screenshot = async (name: string) => {
    await page.mouse.move(1, 1);
    await settle(page);
    await page.screenshot({
      path: save(name + ".png"),
      animations: "disabled",
      timeout: 10000,
    });
  };
  const review = page.getByTestId(testIds.txReview).last();
  if (pending) await expect(review).toBeVisible();
  const sheet = page.getByTestId("activity-sheet");
  const actions = review.locator("footer button");
  const controls = {
    review: await review.isVisible(),
    sheet: await sheet.isVisible(),
    actions: await actions.evaluateAll((buttons) =>
      buttons.map((button) => ({
        label: (button as HTMLElement).innerText.trim(),
        disabled: button.matches(":disabled"),
      })),
    ),
    send: await page.getByTestId(testIds.send).isVisible(),
    stop: await page.getByTestId(testIds.stop).isVisible(),
  };
  if (controls.review) await screenshot("review");
  if (controls.sheet) {
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(sheet).toBeHidden();
  }
  const clicks: { target: string; firstTry: boolean }[] = [];
  await open(header, clicks);
  await user.scrollIntoViewIfNeeded();
  await screenshot("overview");

  const lines = trace.locator("button:has([data-testid=trace-burst-title])");
  const summaries = await lines.evaluateAll((buttons) =>
    buttons.map((button) => ({
      title: button.querySelector("[data-testid=trace-burst-title]")
        ?.textContent,
      count: button.querySelector('[data-flip="count"]')?.textContent,
      truncated: Array.from(
        button.querySelectorAll<HTMLElement>("[data-testid=trace-burst-title]"),
      ).some((el) => el.scrollWidth > el.clientWidth + 1),
      chips: Array.from(button.querySelectorAll("[data-chip]"))
        .filter((el) => el.getClientRects().length)
        .map((el) => el.textContent),
    })),
  );
  for (const control of await lines.all()) await open(control, clicks);
  await settle(page);
  for (const control of await trace
    .locator(".aui-working-trace-more:visible")
    .all()) {
    if ((await control.innerText()).startsWith("Show all"))
      await control.click({ timeout: 5000 });
  }
  await settle(page);
  const steps = trace.getByTestId(testIds.traceStep);
  if (!question) await expect(steps.first()).toBeVisible();
  const rows = await trace.locator(".aui-working-step").evaluateAll((nodes) =>
    nodes.map((el) => {
      const title = el.querySelector<HTMLElement>(
        ".aui-working-step-header .truncate",
      )!;
      const label = el.querySelector(".aui-working-step-header .sr-only");
      const box = el.getBoundingClientRect();
      return {
        title: title.textContent,
        status: label?.textContent,
        truncated: title.scrollWidth > title.clientWidth + 1,
        visible: !el.closest("[inert]") && box.width > 0 && box.height > 0,
        overflow:
          box.left < -1 ||
          box.right > innerWidth + 1 ||
          el.scrollWidth > el.clientWidth + 1,
        chips: Array.from(el.querySelectorAll<HTMLElement>("[data-chip]")).map(
          (chip) => ({
            label: chip.textContent,
            kind: chip.dataset.chip,
            overflow: chip.getBoundingClientRect().right > innerWidth + 1,
            marks: Array.from(
              chip.querySelectorAll<HTMLElement>(
                "[data-token-mark],[data-package-icon]",
              ),
            ).map(({ dataset }) => ({
              url: dataset.tokenMark ?? dataset.packageIcon,
              badge: dataset.tokenBadge,
              genericSymbol: dataset.tokenSymbol,
            })),
          }),
        ),
      };
    }),
  );
  const marks = await trace.evaluate(async (root) => {
    const urls = new Set<string>();
    for (const mark of root.querySelectorAll<HTMLElement>(
      "[data-token-mark],[data-token-badge],[data-package-icon]",
    )) {
      for (const value of [
        mark.dataset.tokenMark,
        mark.dataset.tokenBadge,
        mark.dataset.packageIcon,
      ]) {
        if (value && value !== "generic") urls.add(value);
      }
    }
    return Promise.all(
      [...urls].map(async (url) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = url;
        try {
          await img.decode();
        } catch {
          return { url, decoded: false };
        }
        return {
          url,
          decoded: true,
          width: img.naturalWidth,
          height: img.naturalHeight,
        };
      }),
    );
  });
  await user.scrollIntoViewIfNeeded();
  await screenshot("expanded");
  if ((await steps.count()) > 8) {
    await steps
      .nth(Math.floor((await steps.count()) / 2))
      .evaluate((el) =>
        el.scrollIntoView({ block: "center", behavior: "instant" }),
      );
    await screenshot("middle");
  }
  if (
    rows.length > 0 &&
    !(await steps
      .last()
      .evaluate(
        (el) => el.getBoundingClientRect().bottom < window.innerHeight - 180,
      ))
  ) {
    await steps
      .last()
      .evaluate((el) =>
        el.scrollIntoView({ block: "center", behavior: "instant" }),
      );
    await screenshot("end");
  }
  // Keep the baseline captures unchanged. Open each real group afterwards,
  // then prove the first available member disclosure without recording payloads.
  const groups = [];
  for (const control of await trace.locator("button[data-group-size]").all()) {
    const row = control.locator("..");
    const size = Number(await control.getAttribute("data-group-size"));
    const wasOpen = (await control.getAttribute("aria-expanded")) === "true";
    await open(control, clicks);
    const list = row.getByTestId("trace-group-members");
    const members = list.locator(":scope > div > button");
    await expect(members).toHaveCount(size);
    await control.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await screenshot(`group-${groups.length + 1}`);
    const labels = await members.evaluateAll((items) =>
      items.map((button) => ({
        caption: button.getAttribute("aria-label") ?? button.textContent,
        truncated: Array.from(
          button.querySelectorAll<HTMLElement>(".truncate"),
        ).some((el) => el.scrollWidth > el.clientWidth + 1),
        overflow: button.scrollWidth > button.clientWidth + 1,
      })),
    );
    const first = list.locator(":scope > div > button:enabled").first();
    const detail = (await first.count()) > 0;
    groups.push({
      title: await control.locator(".truncate").innerText(),
      size,
      labels,
      detail,
    });
    if (detail) {
      const wasExpanded =
        (await first.getAttribute("aria-expanded")) === "true";
      await open(first, clicks);
      await expect(
        first
          .locator("..")
          .locator('[data-testid="trace-details"], pre')
          .first(),
      ).toBeVisible();
      if (!wasExpanded) await first.click();
    }
    if (!wasOpen) await control.click();
  }
  return {
    header: await header.innerText(),
    question,
    clicks,
    summaries,
    groups,
    rows,
    marks,
    controls,
    unresolved: await page
      .getByText("Reference unavailable", { exact: true })
      .count(),
  };
}
