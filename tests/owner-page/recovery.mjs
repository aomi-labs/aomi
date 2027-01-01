// The file the page is given, saved with Aomi's own button.
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const WIDGET = resolve(ROOT, "packages/widget");
const fromTsup = createRequire(
  createRequire(resolve(WIDGET, "package.json")).resolve("tsup/package.json"),
);

let bundle;
/** "Save recovery file", with what the server answers about a protection. */
const button = () =>
  (bundle ??= fromTsup("esbuild")
    .build({
      stdin: {
        contents: `
          import { createElement } from "react";
          import { createRoot } from "react-dom/client";
          import { parseProtection } from "${ROOT}/packages/client/src/account/protection";
          import { RecoveryRow } from "@/account/protection/recovery-row";
          window.show = (answer) =>
            createRoot(document.getElementById("app")).render(
              createElement(RecoveryRow, { protection: parseProtection(answer) }),
            );
        `,
        resolveDir: WIDGET,
        loader: "ts",
      },
      alias: { "@": resolve(WIDGET, "src") },
      bundle: true,
      format: "iife",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"' },
      write: false,
      logLevel: "error",
    })
    .then(({ outputFiles: [file] }) => file.text));

/** What the owner has on the disk after the click, for this `recovery`. */
export async function savedFile({ browser, url }, recovery) {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  await page.route(url, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div id="app"></div>',
    }),
  );
  await page.goto(url);
  await page.addScriptTag({ content: await button() });
  await page.evaluate((answer) => window.show(answer), {
    wallet: { id: "w-1", name: "Trading", standing: "active" },
    revision: 1,
    text: "",
    owners: { evm: null, solana: null },
    chains: [],
    open: null,
    recovery,
  });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save recovery file" }).click();
  const text = await readFile(await (await download).path(), "utf8");
  await context.close();
  return text;
}
