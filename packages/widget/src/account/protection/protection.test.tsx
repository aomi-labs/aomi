import { createRequire } from "node:module";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shortAddress, type AomiWalletRules } from "@aomi-labs/client";
import { ScheduledContext } from "@/scheduled/frame";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { RulesPage } from "@/account/rules/rules-page";
import {
  FakeProtection,
  type FakeProtectionSeed,
} from "../../../../../tests/e2e/fake-backend/protection";
import {
  ARBITRUM,
  ETHEREUM,
  BASE,
  FakeRulesError,
  FakeWalletRules,
  RULE_CATALOG,
  SOLANA,
} from "../../../../../tests/e2e/fake-backend/rules";
import { fixtureKeys } from "../../../../../tests/e2e/fixture-wallets";

const clientRequire = createRequire(
  createRequire(import.meta.url).resolve("../../../../client/package.json"),
);
const { Keypair, VersionedTransaction } = clientRequire(
  "@solana/web3.js",
) as typeof import("../../../../client/node_modules/@solana/web3.js");

// Two wallets of the browser with real keys: the stand-in checks signatures.
const rabby = privateKeyToAccount(fixtureKeys.evm[0]);
const second = privateKeyToAccount(fixtureKeys.evm[1]);
const phantom = Keypair.fromSeed(new Uint8Array(32).fill(7));
const PHANTOM = phantom.publicKey.toBase58();
const SMART = "0x5afe000000000000000000000000000000000001";

const row = (
  family: "evm" | "svm",
  address: string,
  brand: string,
  extra: Partial<WalletRow> = {},
) =>
  ({
    key: family === "evm" ? `evm:${address.toLowerCase()}` : `svm:${address}`,
    family,
    address,
    brand,
    label: brand,
    kind: "external",
    linked: true,
    state: "ready",
    connectionId: brand,
    ...extra,
  }) as unknown as WalletRow;

type Kit = Record<string, unknown> & {
  identity: { address?: string; svmAddress?: string; chainId?: number };
};
vi.hoisted(() => {
  // jsdom's own array fails the Solana library's checks of Node's.
  globalThis.Uint8Array = Object.getPrototypeOf(Buffer.prototype).constructor;
});
const browser = vi.hoisted(() => ({
  kit: {} as Record<string, unknown>,
  listeners: new Set<() => void>(),
}));
vi.mock("@/wallet/context", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useAomiWalletKit: () =>
      useSyncExternalStore(
        (listener) => {
          browser.listeners.add(listener);
          return () => browser.listeners.delete(listener);
        },
        () => browser.kit,
      ),
  };
});
const setKit = (next: Partial<Kit>) => {
  browser.kit = { ...browser.kit, ...next };
  for (const listener of browser.listeners) listener();
};
const identity = () => (browser.kit as Kit).identity;
vi.mock("@/frame/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/frame/navigation")>()),
  useFrameNavigation: () => ({ page: { name: "rules" }, navigate: vi.fn() }),
}));
vi.mock("@/wallet/picker/wallet-picker-context", () => ({
  useWalletPicker: () => ({ openPicker: vi.fn() }),
}));

let rules: FakeWalletRules;
let protection: FakeProtection;
/** What the wallet was asked to sign, in order, with the chain it was on. */
let asked: { chain: number | "solana"; payload: unknown }[];
let refuse: number;
/** Every request, and an answer put in place of the server's. */
let sent: { method: string; path: string; body: Record<string, unknown> }[];
let instead: (path: string, method: string) => Response | "lost" | undefined;

const YOU = { kind: "owner" as const, name: "You" };
const RULES: AomiWalletRules = {
  everywhere: [
    {
      id: "all",
      action: "spend",
      token: "usdc",
      amount: "200",
      per: "week",
      since: 0,
    },
  ],
  apps: [{ who: "aave", chains: [BASE], access: "run", limits: [] }],
  addresses: [],
  other_apps: "ask",
};
const OWNERS = {
  evm: { address: rabby.address, name: "Rabby" },
  solana: { address: PHANTOM, name: "Phantom" },
};

beforeEach(() => {
  rules = new FakeWalletRules(
    { id: "w-1", name: "Trading" },
    "00000000-0000-4000-8000-",
  );
  rules.save({ revision: rules.read().revision, rules: RULES }, YOU);
  protection = new FakeProtection(rules, () => [
    { family: "evm", address: "0x1111111111111111111111111111111111111111" },
    { family: "svm", address: "11111111111111111111111111111111" },
  ]);
  protection.seed({ waitMs: 0 });
  asked = [];
  sent = [];
  refuse = 0;
  instead = () => undefined;
  const no = () => {
    if (!refuse) return;
    refuse--;
    throw Object.assign(new Error("User rejected the request."), {
      code: 4001,
    });
  };
  browser.kit = {
    isReady: true,
    identity: { address: rabby.address, svmAddress: PHANTOM, chainId: 1 },
    wallets: [
      row("evm", rabby.address, "Rabby"),
      row("evm", second.address, "MetaMask"),
      row("evm", SMART, "Safe"),
      row("svm", PHANTOM, "Phantom"),
    ],
    accounts: [],
    supportedChains: [],
    switchChain: vi.fn(async (chainId: number) =>
      setKit({ identity: { ...identity(), chainId } }),
    ),
    activateWallet: vi.fn(async (key: string) => {
      const found = (browser.kit.wallets as WalletRow[]).find(
        (one) => one.key === key,
      )!;
      setKit({
        identity: {
          ...identity(),
          [found.family === "evm" ? "address" : "svmAddress"]: found.address,
        },
      });
    }),
    signTypedData: vi.fn(async ({ typed_data }) => {
      asked.push({ chain: identity().chainId!, payload: typed_data });
      no();
      const account = identity().address === rabby.address ? rabby : second;
      return { signature: await account.signTypedData(typed_data) };
    }),
    signSolanaTransaction: vi.fn(async ({ unsignedTx }) => {
      asked.push({ chain: "solana", payload: unsignedTx });
      no();
      const tx = VersionedTransaction.deserialize(
        Buffer.from(unsignedTx, "base64"),
      );
      tx.sign([phantom]);
      return { signedTx: Buffer.from(tx.serialize()).toString("base64") };
    }),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname: path } = new URL(String(input), "https://portal.test");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      sent.push({ method, path, body });
      const given = instead(path, method);
      if (given === "lost") throw new TypeError("Failed to fetch");
      if (given) return given;
      try {
        if (path.endsWith("/rules/catalog")) return Response.json(RULE_CATALOG);
        if (path.endsWith("/rules/changes"))
          return Response.json(rules.changes());
        if (path.endsWith("/rules/preview"))
          return Response.json(rules.preview(body));
        if (path.endsWith("/rules"))
          return Response.json(
            method === "GET" ? rules.read() : rules.save(body, YOU),
          );
        if (path.endsWith("/protection"))
          return Response.json(protection.read());
        if (path.endsWith("/protection/prepare"))
          return Response.json(protection.prepare(body));
        if (path.endsWith("/protection/submit"))
          return Response.json(await protection.submit(body));
      } catch (error) {
        if (error instanceof FakeRulesError)
          return Response.json({ error: error.code }, { status: error.status });
        throw error;
      }
      if (path.endsWith("wallets"))
        return Response.json({
          wallets: [
            {
              id: "w-1",
              name: "Trading",
              archived_at: null,
              addresses: [],
              connections: [],
            },
          ],
        });
      return new Response(null, { status: 404 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const page = () =>
  render(
    <ScheduledContext.Provider
      value={{ viewer: "u1", restoring: false } as never}
    >
      <RulesPage />
    </ScheduledContext.Provider>,
  );
const line = () => screen.findByRole("region", { name: "On-chain protection" });
const dialog = () => screen.findByRole("dialog");
const press = async (name: string | RegExp) => {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};
/** jsdom's Blob has no `text()`. */
const textOf = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
const on = (chains: string[], extra: FakeProtectionSeed = {}) =>
  protection.seed({ on: { chains, owners: OWNERS }, ...extra });
const states = () =>
  [...document.querySelectorAll("[data-step]")].map((step) =>
    step.getAttribute("data-state"),
  );
const submits = () =>
  sent.filter(({ path }) => path.endsWith("/protection/submit"));
const made = () =>
  sent.filter(
    ({ path, body }) => path.endsWith("/protection/prepare") && !body.preview,
  );
/** Off, then the setup for Base with its two signatures. */
const setUp = async () => {
  page();
  fireEvent.click(
    within(await line()).getByRole("button", { name: "Turn on" }),
  );
  await press("Continue · 2 signatures");
};

describe("turning protection on", () => {
  it("asks for one signature a click, on the right chain, and says protected only once the chain was read", async () => {
    protection.seed({ waitMs: 60_000 });
    await setUp();
    expect(made()).toHaveLength(0);
    expect(asked).toHaveLength(0);
    await press("Sign 1 of 2");
    await screen.findByRole("button", { name: "Sign 2 of 2" });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      chain: 8453,
      payload: { domain: { chainId: 8453 } },
    });
    await press("Sign 2 of 2");
    await screen.findByRole("button", { name: /Waiting for Base/ });
    expect(states()).toEqual(["sent", "sent"]);
    expect(screen.queryByText(/Protected by/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1)!);
    expect(await line()).toHaveTextContent("Waiting for Base");
  });

  it("ends in Done, and the page says who checks each rule", async () => {
    await setUp();
    await press("Sign 1 of 2");
    expect(
      screen.queryByRole("button", { name: /Save recovery file/ }),
    ).toBeNull();
    await press("Sign 2 of 2");
    await screen.findByRole("button", { name: /Save recovery file/ });
    await press("Done");
    await waitFor(async () =>
      expect(await line()).toHaveTextContent("Protected by on-chain rules on"),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Aave/ })).toHaveTextContent(
        "On chain",
      ),
    );
  });

  it("sends the signature of exactly the message it got", async () => {
    await setUp();
    await press("Sign 1 of 2");
    await waitFor(() => expect(submits()).toHaveLength(1));
    const { next } = (await Response.json(protection.read()).json()).open;
    // The stand-in took it, so the next thing to sign is another step.
    expect(next.step).not.toBe(submits()[0]!.body.step);
    expect(asked[0]!.payload).toMatchObject({ primaryType: "Protection" });
  });

  it("is for the rules the person just saved", async () => {
    page();
    await line();
    const everywhere = await screen.findByRole("region", {
      name: "Everywhere",
    });
    fireEvent.click(within(everywhere).getByRole("button", { name: /USDC/ }));
    await press("Edit");
    fireEvent.change(await screen.findByRole("textbox", { name: "Amount" }), {
      target: { value: "300" },
    });
    await press("Save");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(
      within(await line()).getByRole("button", { name: "Turn on" }),
    );
    await screen.findByRole("button", { name: /^Continue · / });
    expect(screen.queryByText(/The rules changed/)).toBeNull();
  });

  describe("adding a wallet from the owner's menu", () => {
    type Added = (wallet: { family: string; address: string }) => void;
    const ask = async () => {
      const [evm, , , solana] = browser.kit.wallets as WalletRow[];
      const openAddWallet = vi.fn<(family: string, done: Added) => void>();
      setKit({ wallets: [evm!], openAddWallet });
      page();
      fireEvent.click(
        within(await line()).getByRole("button", { name: "Turn on" }),
      );
      fireEvent.click(
        await screen.findByRole("button", { name: /^SVM owner/ }),
      );
      await press("Add a wallet");
      expect(openAddWallet).toHaveBeenCalledOnce();
      const [family, added] = openAddWallet.mock.calls[0]!;
      expect(family).toBe("svm");
      return { evm: evm!, solana: solana!, added };
    };

    it("takes the added one as soon as the account lists it", async () => {
      const { evm, solana, added } = await ask();
      act(() => added({ family: "svm", address: PHANTOM }));
      screen.getByRole("button", { name: "SVM owner: Aomi" });
      act(() => setKit({ wallets: [evm, solana] }));
      await screen.findByRole("button", { name: "SVM owner: Phantom" });
    });

    it("never takes one that comes or becomes active without being added there", async () => {
      const { evm, solana } = await ask();
      // The sheet was closed. Later the wallet app connects or switches.
      act(() => setKit({ wallets: [evm, solana] }));
      act(() => setKit({ wallets: [evm, { ...solana, active: true }] }));
      screen.getByRole("button", { name: "SVM owner: Aomi" });
    });
  });

  it("leaves nothing open when it is closed before the first signature", async () => {
    await setUp();
    await press("Cancel");
    expect(protection.read().open).toBeNull();
    expect(await line()).toHaveTextContent("On-chain protection is off");
  });

  it("names a limit's chains only where its token is", async () => {
    const sol = {
      group: "all_chains" as const,
      text: "1 SOL a day",
      mark: { token: "sol" },
      // As the service counts them: every chosen chain that leaves it to Aomi.
      chains: [BASE],
      on_chain: false,
    };
    const prepare = protection.prepare.bind(protection);
    protection.prepare = (body) => ({ ...prepare(body), lines: [sol] });
    page();
    fireEvent.click(
      within(await line()).getByRole("button", { name: "Turn on" }),
    );
    const kinds = (await screen.findByText("Only Aomi checks these"))
      .parentElement!.parentElement!;
    fireEvent.click(within(kinds).getByRole("button"));
    expect(kinds).toHaveTextContent("SOL");
    expect(kinds).not.toHaveTextContent("Base");
  });

  it("asks once for two quick clicks", async () => {
    await setUp();
    const button = await screen.findByRole("button", { name: "Sign 1 of 2" });
    await act(async () => {
      button.click();
      button.click();
    });
    await screen.findByRole("button", { name: "Sign 2 of 2" });
    expect(asked).toHaveLength(1);
    expect(made()).toHaveLength(1);
  });

  it("shows a no in the wallet, what is true now, and the same button", async () => {
    await setUp();
    refuse = 1;
    await press("Sign 1 of 2");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You rejected it in Rabby. Nothing changed.",
    );
    expect(states()).toEqual(["rejected", "todo"]);
    expect(asked).toHaveLength(1);
    await press("Sign 1 of 2");
    await screen.findByRole("button", { name: "Sign 2 of 2" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("goes on after a reload in the middle with what is left", async () => {
    await setUp();
    await press("Sign 1 of 2");
    await screen.findByRole("button", { name: "Sign 2 of 2" });
    cleanup();
    page();
    const top = await line();
    await waitFor(() => expect(top).toHaveTextContent("to finish protection"));
    expect(asked).toHaveLength(1);
    fireEvent.click(within(top).getByRole("button", { name: "Continue" }));
    await press("Sign 2 of 2");
    await press("Done");
    expect(asked).toHaveLength(2);
  });

  it("closed halfway, says which rules still need a signature", async () => {
    await setUp();
    await press("Sign 1 of 2");
    await screen.findByRole("button", { name: "Sign 2 of 2" });
    await press("Cancel");
    expect(await line()).toHaveTextContent("to finish protection");
    const everywhere = screen.getByRole("region", { name: "Everywhere" });
    await waitFor(() => expect(everywhere).toHaveTextContent("Sign Base"));
    expect(everywhere).not.toHaveTextContent("On Base");
  });

  it("switches the account first and signs on the next click", async () => {
    await setUp();
    act(() => setKit({ identity: { ...identity(), address: second.address } }));
    await press("Switch to Rabby");
    await screen.findByRole("button", { name: "Sign 1 of 2" });
    expect(asked).toHaveLength(0);
    await press("Sign 1 of 2");
    await waitFor(() => expect(asked).toHaveLength(1));
  });

  it("makes a message again that is too old, without signing twice", async () => {
    protection.seed({ validFor: 0 });
    await setUp();
    await press("Sign 1 of 2");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That took too long. Sign it again.",
    );
    expect(asked).toHaveLength(1);
    protection.seed({ validFor: 600 });
    await press("Sign 1 of 2");
    await screen.findByRole("button", { name: "Sign 2 of 2" });
    expect(asked).toHaveLength(2);
  });

  it("sends a signature Aomi never got again, without asking the wallet", async () => {
    await setUp();
    let lost = 1;
    instead = (path) =>
      path.endsWith("/submit") && lost-- > 0 ? "lost" : undefined;
    await press("Sign 1 of 2");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "you don’t sign twice",
    );
    await press("Sign 1 of 2");
    await screen.findByRole("button", { name: "Sign 2 of 2" });
    expect(asked).toHaveLength(1);
  });

  it("shows again what changed since it was read, and asks nothing", async () => {
    await setUp();
    await screen.findByRole("button", { name: "Sign 1 of 2" });
    rules.save(
      {
        revision: rules.read().revision,
        rules: {
          ...RULES,
          everywhere: [{ ...RULES.everywhere[0]!, amount: "900" }],
        },
      },
      YOU,
    );
    await press("Sign 1 of 2");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This changed. Check it again.",
    );
    expect(asked).toHaveLength(0);
    expect(await dialog()).toHaveTextContent("900");
  });

  it("leaves smart wallets out of the owners and says so", async () => {
    page();
    fireEvent.click(
      within(await line()).getByRole("button", { name: "Turn on" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /EVM owner/ }));
    expect(await screen.findByText(/Safe/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /Safe/ })).toBeNull();
  });

  it("signs a Solana wallet’s rules in one transaction, and does not send it", async () => {
    on([SOLANA]);
    rules.save(
      {
        revision: rules.read().revision,
        rules: {
          ...RULES,
          everywhere: [{ ...RULES.everywhere[0]!, amount: "300" }],
        },
      },
      YOU,
    );
    page();
    const top = await line();
    await waitFor(() =>
      expect(top).toHaveTextContent("Sign for Solana to finish your change"),
    );
    fireEvent.click(within(top).getByRole("button", { name: "Continue" }));
    await press("Sign transaction");
    await press("Done");
    expect(asked.map(({ chain }) => chain)).toEqual(["solana"]);
  });
});

describe("a protected wallet", () => {
  it("saves the recovery file exactly as the server wrote it", async () => {
    on([BASE, ARBITRUM]);
    page();
    await press("Manage");
    screen.getByText("With this file you find your wallet again without Aomi.");
    const files: Blob[] = [];
    const names: string[] = [];
    // jsdom has neither.
    Object.assign(URL, {
      createObjectURL: (file: Blob) => (files.push(file), "blob:file"),
      revokeObjectURL: () => undefined,
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        names.push(this.download);
      });
    await press(/Save recovery file/);
    click.mockRestore();
    expect(names).toEqual(["aomi-trading.json"]);
    const kept = JSON.parse(await textOf(files[0]!));
    expect(kept).toEqual(protection.read().recovery);
    // The EVM wallet once for each app wallet, and the one on Solana.
    expect(kept.wallets).toHaveLength(3);
  });

  it("says what each chain counted itself, and leaves out one it can’t read", async () => {
    on([BASE, ARBITRUM]);
    protection.count(BASE, "usdc", 60);
    protection.seed({ unread: [ARBITRUM] });
    page();
    const everywhere = await screen.findByRole("region", {
      name: "Everywhere",
    });
    await waitFor(() =>
      expect(everywhere).toHaveTextContent("On BaseCan’t check Arbitrum"),
    );
    fireEvent.click(within(everywhere).getByRole("button", { name: /USDC/ }));
    const chains = await screen.findByRole("region", { name: "On each chain" });
    expect(chains).toHaveTextContent("Base60 of 200");
    expect(chains).toHaveTextContent("ArbitrumCan’t check");
  });

  it("never reads as off or as 0 where no chain answers", async () => {
    on([BASE]);
    protection.seed({ unread: [BASE] });
    page();
    const everywhere = await screen.findByRole("region", {
      name: "Everywhere",
    });
    await waitFor(() =>
      expect(everywhere).toHaveTextContent("Can’t check Base"),
    );
    expect(everywhere).not.toHaveTextContent("Aomi only");
  });

  it("shows the chain's count where less is left there", async () => {
    on([BASE]);
    protection.count(BASE, "usdc", 150);
    page();
    const everywhere = await screen.findByRole("region", {
      name: "Everywhere",
    });
    await waitFor(() =>
      expect(everywhere).toHaveTextContent("50 left150 of 200 used on Base"),
    );
  });

  it("says where the other supported apps are always signed", async () => {
    on([BASE, SOLANA]);
    page();
    await line();
    // Ethereum is left, so the text is for it and the rest is named.
    expect(
      screen.getByRole("button", { name: /Other supported apps/ }),
    ).toHaveTextContent(/Asks you first.*You sign on 2 chains/);
    await press(/Other supported apps/);
    await screen.findByText("On Base and Solana you always sign.");
  });

  it("never calls the other apps checked where a chain can't be protected", async () => {
    rules.save(
      {
        revision: rules.read().revision,
        rules: { ...RULES, other_apps: "run" },
      },
      YOU,
    );
    on([BASE, ARBITRUM, SOLANA]);
    page();
    await line();
    // Ethereum isn't offered, and they run there.
    expect(
      screen.getByRole("button", { name: /Other supported apps/ }),
    ).toHaveTextContent(/Runs without asking.*You sign on 3 chains/);
  });

  it("changes a limit with one signature a chain", async () => {
    on([BASE, ARBITRUM]);
    page();
    const everywhere = await screen.findByRole("region", {
      name: "Everywhere",
    });
    await waitFor(() => expect(everywhere).toHaveTextContent("On each chain"));
    fireEvent.click(within(everywhere).getByRole("button", { name: /USDC/ }));
    await press("Edit");
    fireEvent.change(await screen.findByRole("textbox", { name: "Amount" }), {
      target: { value: "300" },
    });
    await press("Continue · 2 signatures");
    await press("Sign 1 of 2");
    await press("Sign 2 of 2");
    await press("Done");
    expect(asked.map(({ chain }) => chain)).toEqual([8453, 42161]);
  });

  it("says which chain still has the old rule after a no", async () => {
    on([BASE]);
    page();
    await screen.findByText(/Protected by/);
    rules.save(
      {
        revision: rules.read().revision,
        rules: {
          ...RULES,
          everywhere: [{ ...RULES.everywhere[0]!, amount: "300" }],
        },
      },
      YOU,
    );
    cleanup();
    page();
    const top = await line();
    await waitFor(() =>
      expect(top).toHaveTextContent("Sign for Base to finish your change"),
    );
    fireEvent.click(within(top).getByRole("button", { name: "Continue" }));
    refuse = 1;
    await press("Sign message");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Base still keeps the old rules.",
    );
  });

  it("says a removed app still runs on the chain until it is signed", async () => {
    on([BASE]);
    const { revision, rules: held } = rules.read();
    rules.save(
      { revision, rules: { ...held, apps: [] } },
      { kind: "owner", name: "You" },
    );
    page();
    expect(await line()).toHaveTextContent(
      "Sign for Base to finish your change",
    );
    expect(screen.queryByText(/Protected by/)).toBeNull();
  });

  it("turns off with one signature a chain by the owner", async () => {
    on([BASE, SOLANA]);
    page();
    await press("Manage");
    await press("Turn off");
    await screen.findByRole("button", { name: "Sign 1 of 2" });
    // The whole address would push the line's words out of the sheet.
    const sheet = screen.getByRole("dialog");
    expect(sheet).toHaveTextContent(`${shortAddress(rabby.address)} → Aomi`);
    expect(sheet).not.toHaveTextContent(rabby.address);
    await press("Sign 1 of 2");
    await press("Sign 2 of 2");
    await press("Done");
    await waitFor(async () =>
      expect(await line()).toHaveTextContent("On-chain protection is off"),
    );
    expect(asked.map(({ chain }) => chain)).toEqual([8453, "solana"]);
  });

  it("turns off where it is on while a chain without it doesn’t answer", async () => {
    on([BASE]);
    protection.seed({ unread: [ETHEREUM] });
    page();
    await press("Manage");
    const manage = await screen.findByRole("dialog");
    expect(manage).toHaveTextContent("Protected");
    expect(manage).not.toHaveTextContent("Ethereum");
    await press("Turn off");
    await press("Sign message");
    await press("Done");
    const off = sent.filter(({ path }) => path.endsWith("/protection/prepare"));
    expect(off[0]?.body).toMatchObject({
      action: { kind: "off", chains: [BASE] },
    });
  });

  it("hands it to another wallet: the new one signs, then the old one", async () => {
    on([BASE]);
    page();
    await press("Manage");
    fireEvent.click(await screen.findByRole("button", { name: /EVM owner/ }));
    fireEvent.click(await screen.findByRole("button", { name: /MetaMask/ }));
    await press("Switch to MetaMask");
    await press("Sign 1 of 3");
    await press("Sign 2 of 3");
    await press("Switch to Rabby");
    await press("Sign 3 of 3");
    await press("Done");
    expect(protection.read().owners.evm?.address).toBe(second.address);
  });

  it("says when a chain can’t be read, never that it is off", async () => {
    on([BASE], { unread: [BASE] });
    page();
    const top = await line();
    await waitFor(() =>
      expect(top).toHaveTextContent("Can't check Base right now"),
    );
    expect(screen.queryByText(/protection is off/)).toBeNull();
    // Nor does any rule keep its shield meanwhile.
    expect(
      await screen.findByRole("button", { name: /Aave/ }),
    ).toHaveTextContent("Can’t check Base");
    expect(document.querySelector('[data-shield="on"]')).toBeNull();
    protection.seed({ unread: [] });
    fireEvent.click(within(top).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(top).toHaveTextContent("Protected by"));
  });

  it("can be turned on while a chain without it doesn’t answer", async () => {
    protection.seed({ unread: [ETHEREUM] });
    page();
    const top = await line();
    expect(top).toHaveTextContent("On-chain protection is off");
    expect(within(top).getByRole("button", { name: "Turn on" })).toBeEnabled();
    expect(screen.queryByText(/Can’t check/)).toBeNull();
  });

  it("says so when protection itself can’t be read", async () => {
    let fail = true;
    instead = (path) =>
      fail && path.endsWith("/protection")
        ? Response.json({ error: "unavailable" }, { status: 503 })
        : undefined;
    page();
    const top = await line();
    expect(top).toHaveTextContent("Can’t check on-chain protection right now");
    fail = false;
    fireEvent.click(within(top).getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(top).toHaveTextContent("On-chain protection is off"),
    );
  });
});

it("shows nothing about protection on a server without it", async () => {
  instead = (path) =>
    path.endsWith("/protection")
      ? Response.json({ error: "not_found" }, { status: 404 })
      : undefined;
  page();
  await screen.findByRole("region", { name: "Everywhere" });
  await act(async () => {});
  expect(
    screen.queryByRole("region", { name: "On-chain protection" }),
  ).toBeNull();
});
