import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  AomiClient,
  AomiCommits,
  type AomiSignResult,
  type CommitHandle,
  type CommitView,
} from "@aomi-labs/client";
import {
  FakeOwnerTrade,
  tradePayload,
} from "../../../../tests/e2e/fake-backend/protection";
import { FakeRulesError } from "../../../../tests/e2e/fake-backend/rules";
import { fixtureKeys } from "../../../../tests/e2e/fixture-wallets";
import { CommitApprovePanel } from "./approval";
import { ownerLeg } from "./use-owner-sign";

const BASE = "eip155:8453";
const AGENT = "0x1111111111111111111111111111111111111111";
const rabby = privateKeyToAccount(fixtureKeys.evm[0]!);
const other = privateKeyToAccount(fixtureKeys.evm[1]!);
const row = (address: string, brand: string) => ({
  key: `evm:${address.toLowerCase()}`,
  family: "evm",
  address,
  brand,
  label: brand,
  kind: "external",
  linked: true,
  state: "ready",
  connectionId: brand,
});
const kit = vi.hoisted(() => ({
  isReady: true,
  identity: {} as { address?: string; chainId?: number },
  wallets: [] as unknown[],
  accounts: [],
  supportedChains: [],
  switchChain: vi.fn(),
  activateWallet: vi.fn(async () => undefined),
  signTypedData: vi.fn(),
}));
vi.mock("@/wallet/context", () => ({ useAomiWalletKit: () => kit }));

const TEXT = "Morpho is not in your rules on Base";
const commit = (extra: Partial<CommitView> = {}) =>
  ({
    version: 2,
    commit_id: "cmt_owner",
    thread_id: "t",
    stage_id: "direct:a:0",
    chain_family: "evm",
    chain_ref: "8453",
    signer: AGENT,
    signing_mode: "auto",
    broadcaster: "hosted",
    state: "awaiting_approval",
    transaction_id: null,
    failure_code: null,
    batch: null,
    wallet_attempt: null,
    // Aomi pays there.
    max_network_fee: { amount: "0", payer: "sponsor" },
    action: null,
    // Nobody approves what only the owner's wallet can sign.
    can_approve: false,
    origin: "portal",
    initiator: "portal",
    notify: "portal",
    created_at: 1,
    review: {
      version: 2,
      revision: 1,
      digest: "d",
      legs: [],
      request: {
        type: "execute_evm",
        transactions: [
          {
            chain_id: 8453,
            from: AGENT,
            to: "0x2222222222222222222222222222222222222222",
            data: "0x",
            label: "Supply",
            kind: "transaction",
          },
        ],
        simulation: {
          status: "passed",
          balanceChanges: [],
          approvals: [],
          warnings: [],
          fees: [],
          guards: [],
          gas: null,
          logs: [],
        },
      },
    },
    approval: {
      state: "pending",
      client: "portal",
      expires_at: Math.floor(Date.now() / 1000) + 600,
      approved_at: null,
      approved_by: null,
    },
    rules: {
      verdict: "owner",
      revision: 7,
      title: "Morpho is not in your rules",
      coverage: "full",
      reasons: [
        { kind: "app_not_listed", needs: "owner", text: TEXT, chain: BASE },
      ],
      access: [
        {
          app: "morpho",
          name: "Morpho access",
          allowed: false,
          on_chain: true,
        },
      ],
      checks: [
        {
          limit: "everywhere-usdc",
          name: "Everywhere",
          token: "usdc",
          symbol: "USDC",
          amount: "200",
          used: "65",
          asked: "40",
          over: false,
          on_chain: true,
        },
        {
          // The same limit, as the chain counts it.
          limit: "everywhere-usdc",
          name: "Base",
          chain: BASE,
          token: "usdc",
          symbol: "USDC",
          amount: "200",
          used: "50",
          asked: "40",
          over: false,
          on_chain: true,
        },
      ],
    },
    owner_sign: {
      signer: rabby.address,
      name: null,
      chain: BASE,
      text: TEXT,
    },
    ...extra,
  }) as unknown as CommitView;

let held: CommitView;
let trade: FakeOwnerTrade;
let posts: {
  path: string;
  body: { version: number; result?: AomiSignResult };
}[];
let instead: (path: string) => Response | "lost" | undefined;
let handle: CommitHandle;
const serve = async (input: RequestInfo | URL, init?: RequestInit) => {
  const { pathname: path } = new URL(String(input), "https://portal.test");
  if (init?.method !== "POST")
    return path.includes("cmt_owner")
      ? Response.json({ ...held, commit_id: path.split("/").at(-1) })
      : Response.json({ wallets: [] });
  const body = JSON.parse(String(init.body));
  posts.push({ path, body });
  const given = instead(path);
  if (given === "lost") throw new TypeError("Failed to fetch");
  if (given) return given;
  try {
    if (path.endsWith("/owner-sign")) {
      const ask = trade.prepare(
        { chain: BASE, signer: rabby.address },
        body.version,
        held.version,
      );
      held = { ...held, version: held.version + 1 };
      return Response.json(ask);
    }
    const next = await trade.submit(body.version, held.version, body.result);
    if (next === "sent")
      held = {
        ...held,
        version: held.version + 1,
        state: "confirmed",
        owner_sign: undefined,
      };
    return Response.json(typeof next === "object" ? next : held);
  } catch (error) {
    const { status, code } = error as FakeRulesError;
    return Response.json({ error: code }, { status });
  }
};
/** The rules were asked again and say something else. */
const change = (next: CommitView) => {
  trade.moved();
  held = { ...next, version: held.version + 3 };
};

beforeEach(async () => {
  held = commit();
  trade = new FakeOwnerTrade("cmt");
  posts = [];
  instead = () => undefined;
  kit.identity = { address: rabby.address, chainId: 8453 };
  kit.wallets = [row(rabby.address, "Rabby"), row(other.address, "MetaMask")];
  kit.signTypedData.mockReset().mockImplementation(async ({ typed_data }) => ({
    signature: await rabby.signTypedData(typed_data),
  }));
  kit.activateWallet.mockClear();
  vi.stubGlobal("fetch", vi.fn(serve));
});
afterEach(() => {
  handle?.close();
  cleanup();
  vi.unstubAllGlobals();
});
const open = async () => {
  handle = await new AomiCommits(
    new AomiClient({
      baseUrl: "https://portal.test",
      guest: false,
      fetch: serve as typeof fetch,
    }),
  ).get("cmt_owner");
  const { rerender } = render(<CommitApprovePanel handle={handle} />);
  handle.subscribe(() => rerender(<CommitApprovePanel handle={handle} />));
};
const button = (name: string) => screen.findByRole("button", { name });

it("asks the owner's wallet for exactly this trade, never for a tap", async () => {
  await open();
  const sign = await button("Sign transaction");
  expect(sign.querySelector("[data-wallet-brand]")).toHaveAttribute(
    "data-wallet-brand",
    "rabby",
  );
  expect(screen.getByRole("list", { name: "Rules" })).toHaveTextContent(TEXT);
  expect(posts).toHaveLength(0);
  await act(async () => {
    sign.click();
    sign.click();
  });
  await waitFor(() => expect(held.state).toBe("confirmed"));
  expect(kit.signTypedData).toHaveBeenCalledTimes(1);
  expect(posts.map(({ path }) => path.split("cmt_owner")[1])).toEqual([
    "/owner-sign",
    "/owner-sign/submit",
  ]);
});

it("switches to the owner's wallet before it can be signed", async () => {
  kit.identity = { address: other.address, chainId: 8453 };
  await open();
  fireEvent.click(await button("Switch to Rabby"));
  expect(kit.activateWallet).toHaveBeenCalledWith(
    `evm:${rabby.address.toLowerCase()}`,
  );
  expect(screen.queryByRole("button", { name: /^Sign/ })).toBeNull();
  expect(posts).toHaveLength(0);
});

it("says switch account within the same wallet", async () => {
  kit.identity = { address: other.address, chainId: 8453 };
  kit.wallets = [row(rabby.address, "Rabby"), row(other.address, "Rabby")];
  await open();
  const change = await button("Switch account");
  expect(change).toBeEnabled();
  // Which one: short on the button, whole behind it.
  expect(change).toHaveTextContent(
    `${rabby.address.slice(0, 6)}…${rabby.address.slice(-4)}`,
  );
  expect(change).toHaveAccessibleDescription(rabby.address);
});

it("keeps the trade waiting after a no in the wallet", async () => {
  await open();
  kit.signTypedData.mockRejectedValueOnce(
    Object.assign(new Error("User rejected the request."), { code: 4001 }),
  );
  fireEvent.click(await button("Sign transaction"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "You rejected it in Rabby. Nothing was sent.",
  );
  expect(posts.at(-1)!.body.result).toEqual({ kind: "rejected" });
  expect(held.state).toBe("awaiting_approval");
  expect(await button("Sign transaction")).toBeEnabled();
});

const otherRules = (extra: object) => {
  const { rules } = commit();
  return commit({ rules: { ...rules!, ...extra } });
};
it.each([
  [
    "the rules",
    () => otherRules({ revision: 8 }),
    "Your rules changed. Review it again.",
  ],
  [
    "what the chain still allows",
    () => otherRules({ title: "Over what the chain still allows" }),
    "Over what the chain still allows. Review it again.",
  ],
  [
    "the network fee",
    () => commit({ max_network_fee: { amount: "0.002", payer: "wallet" } }),
    "The network fee went up. Review it again.",
  ],
  ["only the wallet", () => commit(), "The wallet moved since. Sign it again."],
])("reads the card again when %s changed, and says so", async (_, to, said) => {
  await open();
  change(to());
  fireEvent.click(await button("Sign transaction"));
  expect(await screen.findByRole("alert")).toHaveTextContent(said);
  expect(kit.signTypedData).not.toHaveBeenCalled();
  await waitFor(() => expect(handle.view.version).toBe(held.version));
  // What they see now is what the next click is for.
  fireEvent.click(await button("Sign transaction"));
  await waitFor(() => expect(held.state).toBe("confirmed"));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("never sends a signature made for a lower network fee", async () => {
  await open();
  instead = (path) => (path.endsWith("/submit") ? "lost" : undefined);
  fireEvent.click(await button("Sign transaction"));
  await screen.findByText(/didn’t get your signature/);
  instead = () => undefined;
  // The card was read again in the meantime.
  change(commit({ max_network_fee: { amount: "0.002", payer: "wallet" } }));
  await act(async () => void (await handle.refresh()));
  expect(await screen.findByText("Up to 0.002 ETH")).toBeVisible();
  fireEvent.click(await button("Sign transaction"));
  await waitFor(() => expect(held.state).toBe("confirmed"));
  expect(kit.signTypedData).toHaveBeenCalledTimes(2);
});

it("says what a tap was refused for when the network fee went up", async () => {
  const { rules } = commit();
  const tap = (amount?: string) =>
    commit({
      owner_sign: undefined,
      can_approve: true,
      rules: { ...rules!, verdict: "go", reasons: [] },
      max_network_fee: amount ? { amount, payer: "wallet" } : undefined,
    });
  held = tap();
  instead = (path) => {
    if (!path.endsWith("/approve")) return undefined;
    change(tap(held.max_network_fee ? "0.003" : "0.002"));
    return Response.json({ code: "commit_version_conflict" }, { status: 409 });
  };
  await open();
  fireEvent.click(await button("Sign transaction"));
  await screen.findByText("The network fee is known now. Review it again.");
  expect(screen.getByText("Up to 0.002 ETH")).toBeVisible();
  fireEvent.click(await button("Sign transaction"));
  await screen.findByText("The network fee went up. Review it again.");
  expect(screen.getByText("Up to 0.003 ETH")).toBeVisible();
});

it("says what it borrows for a moment, away from the limits", async () => {
  const text = "Borrowed for a moment: 450 USDC from Morpho";
  held = commit({
    rules: {
      ...commit().rules!,
      loans: [
        {
          chain: BASE,
          token: "usdc",
          symbol: "USDC",
          amount: "450",
          from: "Morpho",
          text,
        },
      ],
    },
  });
  await open();
  expect(screen.getByText(text)).toBeVisible();
  expect(screen.getByRole("list", { name: "Rules" })).not.toHaveTextContent(
    text,
  );
});

it("says that a signature came too late for exactly the server's answer", async () => {
  await open();
  instead = (path) =>
    path.endsWith("/submit")
      ? Response.json(
          { error: "commit_owner_signature_expired" },
          { status: 409 },
        )
      : undefined;
  fireEvent.click(await button("Sign transaction"));
  await screen.findByText("Your signature came too late. Sign it again.");
  expect(screen.queryByText(/Couldn’t do that/)).toBeNull();
});

it("says why when the card changed while the wallet was open", async () => {
  await open();
  kit.signTypedData.mockImplementationOnce(async ({ typed_data }) => {
    change(otherRules({ revision: 8 }));
    return { signature: await rabby.signTypedData(typed_data) };
  });
  fireEvent.click(await button("Sign transaction"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Your rules changed. Review it again.",
  );
  expect(held.state).toBe("awaiting_approval");
});

it("takes the card again for a tap when the rules let it go now", async () => {
  await open();
  change(
    commit({
      owner_sign: undefined,
      can_approve: true,
      rules: { ...commit().rules!, revision: 8, verdict: "ask" },
    }),
  );
  fireEvent.click(await button("Sign transaction"));
  await waitFor(() => expect(handle.view.owner_sign).toBeUndefined());
  const sign = await button("Sign transaction");
  expect(sign.querySelector("[data-wallet-brand=rabby]")).toBeNull();
  expect(kit.signTypedData).not.toHaveBeenCalled();
});

it("makes a new one once its time is over, and nothing looks wrong", async () => {
  trade = new FakeOwnerTrade("cmt", 1, -1);
  await open();
  fireEvent.click(await button("Sign transaction"));
  expect(
    await screen.findByText("Your signature came too late. Sign it again."),
  ).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(held.state).toBe("awaiting_approval");
  trade = new FakeOwnerTrade("cmt");
  fireEvent.click(await button("Sign transaction"));
  await waitFor(() => expect(held.state).toBe("confirmed"));
  expect(kit.signTypedData).toHaveBeenCalledTimes(2);
});

it("waits with a trade while the chain changes its own rules", async () => {
  await open();
  instead = () =>
    Response.json({ error: "commit_chain_changing" }, { status: 503 });
  fireEvent.click(await button("Sign transaction"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Base is changing its rules. Try again in a minute.",
  );
  expect(kit.signTypedData).not.toHaveBeenCalled();
});

it("lists each app and each count, the chain's own too", async () => {
  await open();
  const rows = (await screen.findByRole("list", { name: "Rules" })).children;
  const row = (name: string) =>
    [...rows].find((one) => one.textContent!.startsWith(name))!;
  expect(row("Morpho access")).toHaveTextContent("Not allowed");
  expect(row("Everywhere")).toHaveTextContent("105 / 200 USDC");
  expect(row("Base")).toHaveTextContent("90 / 200 USDC");
});

it("says in plain words that a trade is too large for the wallet", async () => {
  kit.signTypedData.mockRejectedValueOnce(
    new Error("The connected SVM wallet cannot sign v1 transactions."),
  );
  await open();
  fireEvent.click(await button("Sign transaction"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This trade is too large for this wallet. Ask Aomi to look for a smaller one.",
  );
  expect(screen.queryByText(/v1 transactions/)).toBeNull();
});

it("says to ask again when the trade would fail by now", async () => {
  instead = (path) =>
    path.endsWith("/owner-sign")
      ? Response.json({ error: "commit_signed_would_fail" }, { status: 422 })
      : undefined;
  await open();
  fireEvent.click(await button("Sign transaction"));
  expect(
    await screen.findByText(/would fail now, so nothing was sent/),
  ).toBeInTheDocument();
  expect(kit.signTypedData).not.toHaveBeenCalled();
});

it.each([
  ["no chain", undefined],
  ["an empty chain", null],
  ["another chain", 1],
])("never asks for a message that names %s", async (_, chainId) => {
  const now = tradePayload(BASE, rabby.address, "cmt:1");
  if (now.payload.kind !== "evm_typed_data")
    throw new Error("typed data expected");
  const { domain, ...typed } = now.payload.typed_data;
  instead = (path) =>
    path.endsWith("/owner-sign")
      ? Response.json({
          ...now,
          payload: {
            kind: "evm_typed_data",
            typed_data: {
              ...typed,
              domain: { ...(domain as object), chainId },
            },
          },
        })
      : undefined;
  await open();
  fireEvent.click(await button("Sign transaction"));
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(kit.signTypedData).not.toHaveBeenCalled();
  expect(posts).toHaveLength(1);
});

it("signs an EVM batch once, as it is one operation", async () => {
  held = commit({
    batch: { ordered_commit_ids: ["cmt_owner", "cmt_owner_2"] },
  });
  await open();
  expect(handle.batch).toHaveLength(2);
  expect(screen.queryByRole("button", { name: /of 2/ })).toBeNull();
  fireEvent.click(await button("Sign transaction"));
  await waitFor(() =>
    expect(handle.batch.map(({ state }) => state)).toEqual([
      "confirmed",
      "confirmed",
    ]),
  );
  expect(kit.signTypedData).toHaveBeenCalledTimes(1);
  // Nothing is left for the owner. What replaces the card is its parent's part.
  expect(ownerLeg(handle).commit).toBeUndefined();
});

it("counts the signatures of a Solana batch, one for each transaction", () => {
  const first = commit({ chain_family: "svm" });
  const leg = (state: CommitView["state"]) =>
    ownerLeg({ batch: [{ ...first, state }, first] });
  const second = { commit: first, label: "Sign 2 of 2" };
  expect(leg("confirmed")).toEqual({ ...second, waits: false });
  // The next one is made from the wallet as the one before leaves it.
  expect(leg("submitted")).toEqual({ ...second, waits: true });
  expect(leg("awaiting_approval")).toMatchObject({
    label: "Sign 1 of 2",
    waits: false,
  });
});

it("shows the same network fee as any trade of this wallet", async () => {
  held.review!.request.simulation = {
    ...held.review!.request.simulation!,
    networkFee: "0.0000014 ETH",
    networkFeeUsd: "< $0.01",
  };
  await open();
  expect(screen.getByText("Network fee").parentElement).toHaveTextContent(
    "Free",
  );
});

it("says that nobody knows the network fee yet, and names no amount", async () => {
  held = commit({ max_network_fee: undefined });
  held.review!.request.simulation!.networkFeeUsd = "< $0.01";
  held.review!.request.simulation!.networkFee = "0.0000014 ETH";
  await open();
  expect(screen.getByText("Can’t tell the network fee yet")).toBeVisible();
  expect(screen.queryByText("Network fee")).toBeNull();
  expect(screen.queryByText(/< \$0\.01|^Free$/)).toBeNull();
});

it("takes a second click for a second signature", async () => {
  trade = new FakeOwnerTrade("cmt", 2);
  await open();
  fireEvent.click(await button("Sign transaction"));
  const second = await button("Sign 2 of 2");
  expect(kit.signTypedData).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(second).toBeEnabled());
  fireEvent.click(second);
  await waitFor(() => expect(held.state).toBe("confirmed"));
  expect(kit.signTypedData).toHaveBeenCalledTimes(2);
});

it("comes back for the owner when the chain refuses what Aomi let through", async () => {
  const { rules } = commit();
  held = commit({
    owner_sign: undefined,
    can_approve: true,
    rules: {
      ...rules!,
      verdict: "ask",
      title: "Asks you first",
      reasons: [
        { kind: "list", needs: "tap", text: "Asks you first", chain: null },
      ],
      checks: [],
    },
  });
  instead = (path) => {
    if (!path.endsWith("/approve")) return undefined;
    held = {
      ...held,
      version: 3,
      state: "needs_signature",
      approval: { ...held.approval!, state: "approved" },
    };
    return Response.json(held);
  };
  await open();
  fireEvent.click(await button("Sign transaction"));
  await waitFor(() => expect(handle.view.state).toBe("needs_signature"));
  held = commit({ version: 4 });
  await act(async () => void (await handle.refresh()));
  const sign = await button("Sign transaction");
  expect(sign.querySelector("[data-wallet-brand]")).toHaveAttribute(
    "data-wallet-brand",
    "rabby",
  );
  expect(screen.getByRole("list", { name: "Rules" })).toHaveTextContent(TEXT);
  // Nothing was asked by itself, and the tap before counts for nothing.
  expect(kit.signTypedData).not.toHaveBeenCalled();
  await waitFor(() => expect(sign).toBeEnabled());
  fireEvent.click(sign);
  await waitFor(() => expect(held.state).toBe("confirmed"));
  expect(kit.signTypedData).toHaveBeenCalledTimes(1);
});

it("sends a signature Aomi never got again without another question", async () => {
  await open();
  let lost = 1;
  instead = (path) =>
    path.endsWith("/submit") && lost-- > 0 ? "lost" : undefined;
  fireEvent.click(await button("Sign transaction"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "you don’t sign twice",
  );
  // Making it moved the version on; the card says the same.
  await act(async () => void (await handle.refresh()));
  expect(handle.view.version).toBe(3);
  fireEvent.click(await button("Sign transaction"));
  await waitFor(() => expect(held.state).toBe("confirmed"));
  expect(kit.signTypedData).toHaveBeenCalledTimes(1);
});

it("offers no tap when only the owner can decide and there is nothing to sign", async () => {
  held = commit({ owner_sign: undefined, can_approve: true });
  await open();
  expect(await button("Sign transaction")).toBeDisabled();
});

it("says that only Ask makes a trade within the rules wait", async () => {
  const { rules } = commit();
  const within = { ...rules!, title: "Within your rules", reasons: [] };
  const why = "Aomi asks you before every trade.";
  held = commit({
    owner_sign: undefined,
    can_approve: true,
    rules: { ...within, verdict: "go" },
  });
  await open();
  expect(await screen.findByText(why)).toBeVisible();
  handle.close();
  cleanup();
  // The rules ask by themselves: the setting is not the reason.
  held = commit({
    owner_sign: undefined,
    can_approve: true,
    rules: { ...within, verdict: "ask", title: "Asks you first" },
  });
  await open();
  await button("Sign transaction");
  expect(screen.queryByText(why)).toBeNull();
});

it("says that the Solana wallet signs v1 transactions, and only on Solana", async () => {
  const phantom = "7YttLkHDoNj9wyDur5pM1ejNaAvT9X4eqaYcHQqtj2G5";
  kit.identity = {
    address: rabby.address,
    chainId: 8453,
    svmAddress: phantom,
    svmCapabilities: { canSignV1Transaction: true },
  } as never;
  await open();
  fireEvent.click(await button("Sign transaction"));
  await waitFor(() => expect(posts.length).toBeGreaterThan(0));
  expect(posts[0]!.body).toEqual({ version: 2 });
  handle.close();
  cleanup();

  posts = [];
  const chain = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
  kit.wallets = [
    {
      ...row(phantom, "Phantom"),
      key: `svm:${phantom}`,
      family: "svm",
      address: phantom,
    },
  ] as never;
  held = commit({
    chain_family: "svm",
    chain_ref: "mainnet-beta",
    owner_sign: { signer: phantom, name: null, chain, text: TEXT },
  });
  instead = (path) => (path.endsWith("/owner-sign") ? "lost" : undefined);
  await open();
  fireEvent.click(await button("Sign transaction"));
  await waitFor(() => expect(posts.length).toBeGreaterThan(0));
  expect(posts[0]!.body).toEqual({
    version: 2,
    can_sign_v1_transaction: true,
  });
});
