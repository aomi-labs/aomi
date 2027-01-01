// The page in a real browser, with a test signer where a wallet would be.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { chromium } from "@playwright/test";

const FOLDER = resolve(import.meta.dirname, "../../apps/owner-page");
const TYPES = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
};

/** Any static host will do: it only hands out the folder. */
export async function openBrowser() {
  const server = createServer(async (request, response) => {
    const name = request.url === "/" ? "index.html" : request.url.slice(1);
    try {
      const body = await readFile(resolve(FOLDER, name));
      response.writeHead(200, { "content-type": TYPES[extname(name)] });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const browser = await chromium.launch({
    executablePath: process.env.AOMI_CHROMIUM_PATH,
  });
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    browser,
    close: async () => {
      await browser.close();
      server.close();
    },
  };
}

/**
 * A page with wallets in it. `evm` and `solana` answer what the page asks a
 * wallet. `servers` answers what it asks a network, by the host's name.
 */
export async function openPage(
  at,
  { evm, solana, servers, colorScheme, viewport },
) {
  const context = await at.browser.newContext({
    colorScheme,
    viewport: viewport ?? { width: 620, height: 900 },
  });
  const page = await context.newPage();
  const errors = [];
  const asked = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.route(
    (url) => url.origin !== new URL(at.url).origin,
    async (route) => {
      const { host } = new URL(route.request().url());
      asked.push(host);
      const question = route.request().postDataJSON();
      const answer = await servers(host, question.method, question.params);
      if (answer === undefined) return route.abort();
      return route.fulfill({
        json: { jsonrpc: "2.0", id: question.id, ...answer },
        headers: { "access-control-allow-origin": "*" },
      });
    },
  );
  await page.exposeFunction("testEvm", async (question) => {
    try {
      return { result: await evm(question) };
    } catch (error) {
      return { error: { message: error.message, code: error.code } };
    }
  });
  await page.exposeFunction("testSolana", async (bytes) =>
    Array.from(await solana.sign(Uint8Array.from(bytes))),
  );
  await page.addInitScript(
    ({ withEvm, address }) => {
      const provider = {
        request: async (question) => {
          const { result, error } = await window.testEvm(question);
          if (error) throw Object.assign(new Error(error.message), error);
          return result;
        },
      };
      const announce = () =>
        window.dispatchEvent(
          new CustomEvent("eip6963:announceProvider", {
            detail: { info: { uuid: "rabby", name: "Rabby" }, provider },
          }),
        );
      if (withEvm) window.addEventListener("eip6963:requestProvider", announce);
      if (!address) return;
      const account = { address, chains: ["solana:mainnet"] };
      const wallet = {
        name: "Phantom",
        chains: ["solana:mainnet"],
        accounts: [],
        features: {
          "standard:connect": {
            connect: async () => ({ accounts: [account] }),
          },
          "solana:signTransaction": {
            signTransaction: async ({ transaction }) => [
              {
                signedTransaction: Uint8Array.from(
                  await window.testSolana(Array.from(transaction)),
                ),
              },
            ],
          },
        },
      };
      window.addEventListener("wallet-standard:app-ready", ({ detail }) =>
        detail.register(wallet),
      );
    },
    { withEvm: Boolean(evm), address: solana?.address },
  );
  await page.goto(at.url);
  return { page, errors, asked, context };
}

const settledPage = (page) =>
  page.waitForFunction(
    () => !document.getElementById("held").textContent.includes("Reading"),
    undefined,
    { timeout: 90_000 },
  );

export const owner = (page) => ({
  connect: async (name) => {
    await page.locator(`[data-wallet="${name}"] button`).click();
    await page.locator(`[data-wallet="${name}"] .address`).waitFor();
    await settledPage(page);
  },
  openFile: async (content) => {
    await page.locator("#file").setInputFiles({
      name: "wallets.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        typeof content === "string" ? content : JSON.stringify(content),
      ),
    });
    await page.waitForTimeout(100);
    await settledPage(page);
  },
  add: async (address) => {
    await page.locator("#address").fill(address);
    await page.locator("#add button[type=submit]").click();
    await page.waitForTimeout(100);
    await settledPage(page);
  },
  settled: () => settledPage(page),
  held: () => page.locator("#held > li").allInnerTexts(),
  notes: () => page.locator("#notes > li").allInnerTexts(),
  row: (token) => page.locator(`[data-token="${token}"]`),
  sheet: page.locator("#sheet"),
  status: () => page.locator("#sheet [role=status]").innerText(),
  /** Presses the one way on, and waits until the page is ready again. */
  next: async (label) => {
    const press = page.locator("#sheet .primary");
    if ((await press.innerText()) !== label) {
      throw new Error(`"${await press.innerText()}" instead of "${label}"`);
    }
    await press.click();
    await page.waitForFunction(
      () => !document.querySelector("#sheet .primary")?.disabled,
      undefined,
      { timeout: 120_000 },
    );
  },
  close: async () => {
    await page.locator("#sheet .buttons button").first().click();
    await settledPage(page);
  },
});

/** Runs a program of the copies and stops it in the end. */
export async function rpc(url, method, params = []) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const answer = await response.json();
  if (answer.error) {
    throw new Error(`${method}: ${JSON.stringify(answer.error).slice(0, 400)}`);
  }
  return answer.result;
}
