// The page outside Aomi on a local copy of Base. See run.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import {
  concatHex,
  encodeAbiParameters,
  encodeDeployData,
  encodeFunctionData,
  getContractAddress,
  parseAbi,
  parseAbiParameters,
  parseEther,
  keccak256,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { openBrowser, openPage, owner, rpc } from "./browser.mjs";
import { savedFile } from "./recovery.mjs";

const COPY = process.env.BASE_COPY;
const BASE = "base-rpc.publicnode.com";
const ENTRY_POINT = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
const DELEGATOR = "0x48dBe696A4D990079e039489bA2053B36E8FFEC4";
const FACTORY = "0x69Aa2f9fe1572F1B640E1bbc512f5c3a734fc77c";
const MANAGER = "0xdb9B1e94B5b69Df7e401DDbedE43491141047dB3";
const NUMBERS = "0xDE4f2FAC4B3D87A1d9953Ca5FC09FCa7F366254f";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const WETH = "0x4200000000000000000000000000000000000006";
const PROXY = readFileSync(
  resolve(import.meta.dirname, "erc1967-proxy.hex"),
  "utf8",
).trim();
const abi = parseAbi([
  "function deploy(bytes bytecode, bytes32 salt) returns (address)",
  "function initialize(address owner, string[] keyIds, uint256[] xValues, uint256[] yValues)",
  "function transferOwnership(address newOwner)",
  "function owner() view returns (address)",
  "function pause()",
  "function unpause()",
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function currentNonce(address manager, address delegator) view returns (uint256)",
  "function redeemDelegations(bytes[] contexts, bytes32[] modes, bytes[] executions)",
  "constructor(address implementation, bytes data)",
]);
const usdc = (amount) => BigInt(amount) * 1_000_000n;
const word = (value) => `0x${BigInt(value).toString(16).padStart(64, "0")}`;
const ask = (method, ...params) => rpc(COPY, method, params);

const view = (to, functionName, args = []) =>
  ask(
    "eth_call",
    { to, data: encodeFunctionData({ abi, functionName, args }) },
    "latest",
  ).then(BigInt);
const holds = (who, token = USDC) => view(token, "balanceOf", [who]);
const coins = (who) => ask("eth_getBalance", who, "latest").then(BigInt);
const number = (who) => view(NUMBERS, "currentNonce", [MANAGER, who]);

/** A transaction by anyone. Whether the chain took it. */
async function send(from, to, data, value = 0n) {
  await ask("anvil_impersonateAccount", from);
  await ask("anvil_setBalance", from, word(parseEther("10")));
  const hash = await ask("eth_sendTransaction", {
    from,
    to,
    data,
    value: word(value).replace(/^0x0+(?=.)/, "0x"),
    gas: "0x4c4b40",
  });
  for (;;) {
    // The network behind the copy refuses to look for one it doesn't know.
    const receipt = await ask("eth_getTransactionReceipt", hash).catch(
      () => null,
    );
    if (receipt) return receipt.status === "0x1";
    await new Promise((done) => setTimeout(done, 50));
  }
}

async function makeWallet(firstOwner) {
  const bytecode = encodeDeployData({
    abi,
    bytecode: PROXY.startsWith("0x") ? PROXY : `0x${PROXY}`,
    args: [
      DELEGATOR,
      encodeFunctionData({
        abi,
        functionName: "initialize",
        args: [firstOwner, [], [], []],
      }),
    ],
  });
  const salt = generatePrivateKey();
  const address = getContractAddress({
    opcode: "CREATE2",
    from: FACTORY,
    salt,
    bytecodeHash: keccak256(bytecode),
  });
  const data = encodeFunctionData({
    abi,
    functionName: "deploy",
    args: [bytecode, salt],
  });
  assert(await send(firstOwner, FACTORY, data));
  return address;
}

const DELEGATION = {
  Delegation: [
    { name: "delegate", type: "address" },
    { name: "delegator", type: "address" },
    { name: "authority", type: "bytes32" },
    { name: "caveats", type: "Caveat[]" },
    { name: "salt", type: "uint256" },
  ],
  Caveat: [
    { name: "enforcer", type: "address" },
    { name: "terms", type: "bytes" },
  ],
};

/** A message for Aomi's key that ends with the wallet's number. */
async function message(user, key, wallet, at) {
  const delegation = {
    delegate: key,
    delegator: wallet,
    authority: `0x${"ff".repeat(32)}`,
    caveats: [{ enforcer: NUMBERS, terms: word(at) }],
    salt: 0n,
  };
  const signature = await user.signTypedData({
    domain: {
      name: "DelegationManager",
      version: "1",
      chainId: 8453,
      verifyingContract: MANAGER,
    },
    types: DELEGATION,
    primaryType: "Delegation",
    message: delegation,
  });
  const caveats = delegation.caveats.map((caveat) => ({
    ...caveat,
    args: "0x",
  }));
  const context = encodeAbiParameters(
    parseAbiParameters([
      "Delegation[]",
      "struct Delegation { address delegate; address delegator; bytes32 authority; Caveat[] caveats; uint256 salt; bytes signature; }",
      "struct Caveat { address enforcer; bytes terms; bytes args; }",
    ]),
    [[{ ...delegation, caveats, signature }]],
  );
  /** Aomi's key takes 1 USDC with it. Whether the chain let it. */
  return () => {
    const pay = encodeFunctionData({
      abi,
      functionName: "transfer",
      args: [key, usdc(1)],
    });
    const execution = concatHex([USDC, word(0), pay]);
    return send(
      key,
      MANAGER,
      encodeFunctionData({
        abi,
        functionName: "redeemDelegations",
        args: [[context], [word(0)], [execution]],
      }),
    );
  };
}

/** A protected wallet: the user owns it and its app wallet. */
async function protectedWallet() {
  const user = privateKeyToAccount(generatePrivateKey());
  const key = privateKeyToAccount(generatePrivateKey()).address;
  const wallet = await makeWallet(key);
  const app = await makeWallet(user.address);
  const give = encodeFunctionData({
    abi,
    functionName: "transferOwnership",
    args: [user.address],
  });
  assert(await send(ENTRY_POINT, wallet, give));
  await ask("anvil_dealERC20", wallet, USDC, word(usdc(5000)));
  await ask("anvil_dealERC20", app, USDC, word(usdc(9)));
  await ask("anvil_setBalance", user.address, word(parseEther("1")));
  const [now, nowApp] = [await number(wallet), await number(app)];
  return {
    user,
    key,
    wallet,
    app,
    messages: {
      live: await message(user, key, wallet, now),
      next: await message(user, key, wallet, now + 1n),
      later: await message(user, key, wallet, now + 2n),
      app: await message(user, key, app, nowApp),
    },
    file: { wallets: [{ address: wallet, app_wallet: app }] },
  };
}

/** The owner's wallet app. It notes everything it was asked. */
function signer(user) {
  const wallet = {
    requests: [],
    chain: 8453,
    refuses: false,
    active: user.address,
  };
  wallet.answer = async ({ method, params }) => {
    wallet.requests.push({ method, params });
    if (method === "eth_requestAccounts" || method === "eth_accounts") {
      return [wallet.active.toLowerCase()];
    }
    if (method === "eth_chainId") return `0x${wallet.chain.toString(16)}`;
    if (method === "wallet_switchEthereumChain") {
      wallet.chain = Number(params[0].chainId);
      return null;
    }
    if (wallet.refuses) {
      throw Object.assign(new Error("User rejected"), { code: 4001 });
    }
    if (method === "eth_signTypedData_v4") {
      const { types, ...typed } = JSON.parse(params[1]);
      const { EIP712Domain: _, ...own } = types;
      assert.equal(typed.domain.chainId, wallet.chain);
      return user.signTypedData({ ...typed, types: own });
    }
    assert.equal(method, "eth_sendTransaction");
    const [{ from, to, data, gas, value }] = params;
    assert.equal(from, user.address);
    const signed = await user.signTransaction({
      type: "eip1559",
      chainId: 8453,
      nonce: Number(await ask("eth_getTransactionCount", from, "latest")),
      to,
      data,
      value: BigInt(value),
      gas: BigInt(gas),
      maxFeePerGas: 1_000_000_000n,
      maxPriorityFeePerGas: 1_000_000n,
    });
    return ask("eth_sendRawTransaction", signed);
  };
  wallet.signed = () =>
    wallet.requests.filter(({ method }) => /sign|send/i.test(method));
  return wallet;
}

const IDS = {
  "ethereum-rpc.publicnode.com": 1,
  "arbitrum-one-rpc.publicnode.com": 42161,
  "optimism-rpc.publicnode.com": 10,
  "polygon-bor-rpc.publicnode.com": 137,
  "bsc-rpc.publicnode.com": 56,
  "avalanche-c-chain-rpc.publicnode.com": 43114,
  "rpc.mainnet.chain.robinhood.com": 4663,
  "rpc.monad.xyz": 143,
  "mainnet.megaeth.com": 4326,
  "rpc.mainnet.arc.io": 5042,
};
/** Base is the copy. On every other network nothing of the user is there. */
const servers =
  ({ searches = false, down = [] } = {}) =>
  async (host, method, params) => {
    if (down.includes(host)) return undefined;
    if (method === "eth_getLogs") {
      if (host !== BASE) return { result: [] };
      if (!searches) {
        return { error: { code: -32701, message: "specify an address" } };
      }
      const [{ topics }] = params;
      const fromBlock = process.env.BASE_BLOCK;
      return {
        result: await ask("eth_getLogs", {
          topics,
          fromBlock,
          toBlock: "latest",
        }),
      };
    }
    if (host === BASE) {
      try {
        return { result: await ask(method, ...params) };
      } catch (error) {
        return { error: { code: 3, message: error.message } };
      }
    }
    if (method === "eth_chainId")
      return { result: `0x${IDS[host].toString(16)}` };
    return { result: method === "eth_getCode" ? "0x" : word(0) };
  };

let at;
before(async () => {
  at = await openBrowser();
});
after(() => at.close());

async function visit(wallet, options = {}) {
  const app = signer(wallet.user);
  const opened = await openPage(at, {
    evm: app.answer,
    servers: servers(options),
    ...options,
  });
  const me = owner(opened.page);
  await me.connect("Rabby");
  return { ...opened, me, app };
}

test("takes money out and ends the access, and nothing is left for the key", async () => {
  const wallet = await protectedWallet();
  await ask("anvil_setBalance", wallet.wallet, word(parseEther("0.5")));
  assert(await wallet.messages.live(), "the key can act before");
  assert(await wallet.messages.app(), "and in the app wallet");
  const { me, app, page, errors } = await visit(wallet);
  assert.deepEqual(await me.held(), ["No wallet of this owner found."]);
  assert.match(
    (await me.notes()).join(),
    /Public servers may not find every wallet/,
  );

  await me.openFile(wallet.file);
  assert.match(
    await me.row("USDC").innerText(),
    /^USDC\s+Base\s+5,007\s+Take out$/,
  );
  assert.match(await me.row("ETH").innerText(), /0\.5/);
  assert.deepEqual(app.signed(), [], "nothing to sign until a click");

  // Everything of one holding, to the owner.
  await me.row("USDC").getByRole("button").click();
  await me.next("Continue");
  const words = await me.sheet.innerText();
  for (const part of [
    "4,999 USDC",
    "Base",
    wallet.wallet,
    wallet.user.address,
    "Rabby, the owner",
  ]) {
    assert(words.includes(part), `${part} in ${words}`);
  }
  assert.deepEqual(app.signed(), []);
  app.refuses = true;
  await me.next("Sign");
  assert.equal(await me.status(), "You said no in your wallet.");
  app.refuses = false;
  await me.next("Sign");
  assert.equal(app.signed().at(-1).method, "eth_signTypedData_v4");
  assert.equal(
    await holds(wallet.wallet),
    usdc(4999),
    "a signature moves nothing",
  );
  await me.next("Send");
  assert.equal(await me.status(), "4,999 USDC left the wallet.");
  assert.equal(await holds(wallet.wallet), 0n);
  assert.equal(await holds(wallet.user.address), usdc(4999));
  await me.close();

  // A part of the coin, to somebody else.
  const friend = privateKeyToAccount(generatePrivateKey()).address;
  await me.row("ETH").getByRole("button").click();
  const [amount, to] = [
    me.sheet.getByLabel("Amount"),
    me.sheet.getByLabel("To"),
  ];
  for (const [wrong, says] of [
    [["0.6", friend], "That is more than can leave."],
    [["0", friend], "That is no amount."],
    [["0.2", `${friend.slice(0, -1)}`], "That address is wrong."],
    [
      [
        "0.2",
        friend
          .replace(/[a-f]/, (x) => x.toUpperCase())
          .replace(/[A-F](?=[^A-F]*$)/, (x) => x.toLowerCase()),
      ],
      "That address is wrong.",
    ],
    [["0.2", wallet.wallet], "It is there already."],
  ]) {
    await amount.fill(wrong[0]);
    await to.fill(wrong[1]);
    await me.next("Continue");
    assert.equal(await me.status(), says, wrong.join(" "));
  }
  await amount.fill("0.2");
  await to.fill(friend);
  await me.next("Continue");
  assert.match(
    await me.sheet.innerText(),
    new RegExp(`${friend}\\s+Not the owner`),
  );
  await me.next("Sign");
  await me.next("Send");
  assert.equal(await coins(friend), parseEther("0.2"));
  await me.close();

  // The end.
  await ask("anvil_dealERC20", wallet.wallet, USDC, word(usdc(50)));
  assert.match(
    await page.locator("#end-says").innerText(),
    /Base 2 signatures/,
  );
  const numbers = [await number(wallet.wallet), await number(wallet.app)];
  await page.locator("#end-access").click();
  assert.match(await me.sheet.innerText(), /Nothing\. No money moves\./);
  await me.next("Sign on Base");
  await me.next("Sign on Base");
  assert.equal(await number(wallet.wallet), numbers[0]);
  await me.next("Send");
  assert.match(await me.status(), /no access/);
  await me.close();
  assert((await number(wallet.wallet)) > numbers[0]);
  assert((await number(wallet.app)) > numbers[1]);
  for (const [name, take] of Object.entries(wallet.messages)) {
    assert.equal(await take(), false, `${name} is over`);
  }
  assert.equal(await page.locator("#end").innerText(), "Aomi’s access ended");
  assert.match(
    await page.locator("#end-says").innerText(),
    /can’t use the wallets/,
  );
  assert.equal(await holds(wallet.wallet), usdc(50));
  assert.deepEqual(errors, []);
});

test("works while MetaMask's manager is paused, without ETH in the wallet", async () => {
  const wallet = await protectedWallet();
  const boss = `0x${(await view(MANAGER, "owner")).toString(16).padStart(40, "0")}`;
  const only = (functionName) =>
    send(boss, MANAGER, encodeFunctionData({ abi, functionName }));
  assert(await only("pause"));
  try {
    assert.equal(await wallet.messages.live(), false);
    const { me, page } = await visit(wallet, { searches: true });
    // This server can search, so no file is needed.
    assert.match(await me.row("USDC").innerText(), /5,009/);
    await me.row("USDC").getByRole("button").click();
    await me.next("Continue");
    await me.next("Sign");
    await me.next("Send");
    await me.close();
    assert.equal(await holds(wallet.wallet), 0n);
    await page.locator("#end-access").click();
    await me.next("Sign on Base");
    await me.next("Sign on Base");
    await me.next("Send");
    await me.close();
    assert.equal(await page.locator("#end").innerText(), "Aomi’s access ended");
    assert.equal(await page.locator("#end-access").isVisible(), false);
  } finally {
    assert(await only("unpause"));
  }
  await ask("anvil_dealERC20", wallet.wallet, USDC, word(usdc(50)));
  for (const take of Object.values(wallet.messages)) {
    assert.equal(await take(), false);
  }
});

test("shows nothing that the chain doesn't say is this owner's", async () => {
  const [mine, theirs] = [await protectedWallet(), await protectedWallet()];
  const bare = await makeWallet(mine.key);
  await ask("anvil_dealERC20", bare, USDC, word(usdc(70)));
  const { me, app, page } = await visit(mine);
  for (const bad of [
    "no json",
    "[]",
    '{"wallets":7}',
    '{"wallets":[{"address":"0x12"}]}',
  ]) {
    await me.openFile(bad);
    assert.equal(
      await page.locator("#said").innerText(),
      "No wallet in that file.",
      bad,
    );
  }
  await me.openFile({
    wallets: [
      { address: theirs.wallet, app_wallet: theirs.app },
      { address: USDC },
      { address: bare },
    ],
    // Not read at all.
    transactions: [{ to: theirs.user.address, data: "0x1234" }],
    recipient: theirs.user.address,
  });
  assert.deepEqual(await me.held(), ["No wallet of this owner found."]);
  const notes = (await me.notes()).join("\n");
  assert.match(notes, /0x8335…2913 on Base is no agent wallet/);
  for (const address of [theirs.wallet, bare]) {
    assert(
      notes.includes(
        `${address.slice(0, 6)}…${address.slice(-4)} on Base has another owner. Without protection that is Aomi’s key, and this page can’t move its money.`,
      ),
      notes,
    );
  }
  assert.equal(await page.locator("#end-access").isEnabled(), false);

  // Only the agent wallet is known: the app wallet is missed, and said so.
  await me.add(mine.wallet);
  assert.match(await me.row("USDC").innerText(), /5,000/);
  assert.match(
    await page.locator("#end-more").innerText(),
    /app wallet on Base isn’t known/,
  );
  await me.row("USDC").getByRole("button").click();
  assert.equal(await me.sheet.getByLabel("To").inputValue(), mine.user.address);
  await me.close();
  assert.deepEqual(app.signed(), []);
});

test("opens the file Aomi saves, and adds up every app wallet in it", async () => {
  const its = await protectedWallet();
  const older = await makeWallet(its.user.address);
  await ask("anvil_dealERC20", older, USDC, word(usdc(3)));
  const { me } = await visit(its);
  const file = await savedFile(at, {
    wallets: [
      { address: its.wallet, app_wallet: older },
      { address: its.wallet, app_wallet: its.app },
      { address: its.wallet },
    ],
    tokens: [{ chain: 8453, address: USDC }],
  });
  await me.openFile(file);
  assert.match(
    await me.row("USDC").innerText(),
    /^USDC\s+Base\s+5,012\s+Take out$/,
  );
});

test("asks for the right account and the right network first", async () => {
  const wallet = await protectedWallet();
  const { me, app } = await visit(wallet);
  await me.openFile(wallet.file);
  await me.row("USDC").getByRole("button").click();
  await me.next("Continue");
  app.active = privateKeyToAccount(generatePrivateKey()).address;
  await me.next("Sign");
  assert.equal(
    await me.status(),
    `Choose ${wallet.user.address} in Rabby first.`,
  );
  app.active = wallet.user.address;
  app.chain = 1;
  await me.next("Sign");
  assert.equal(app.chain, 8453);
  app.chain = 1;
  await me.next("Send");
  assert.equal(app.chain, 8453);
  assert.equal(await holds(wallet.wallet), 0n);
  await me.close();
  await ask("anvil_setBalance", wallet.user.address, "0x0");
  await me.row("USDC").getByRole("button").click();
  await me.next("Continue");
  const before = app.signed().length;
  await me.next("Sign");
  assert.equal(await me.status(), "Rabby needs some ETH on Base for the fee.");
  assert.equal(app.signed().length, before);
});

test("says what it can't read, and never shows it as zero", async () => {
  const wallet = await protectedWallet();
  const down = ["rpc.monad.xyz"];
  const { me, page, asked } = await visit(wallet, { down });
  await me.openFile(wallet.file);
  assert.match(
    (await me.held()).join("\n"),
    /Monad\s+Can’t be read\s+Try again/,
  );
  assert.match((await me.notes()).join("\n"), /Monad doesn’t answer\./);
  down.push(BASE);
  await page.locator("#held button", { hasText: "Try again" }).click();
  await page.waitForTimeout(100);
  await me.settled();
  const held = (await me.held()).join("\n");
  assert.match(held, /Base, Monad|Monad, Base/);
  assert(!held.includes("0"), held);
  assert.equal(await page.locator("#end-access").isEnabled(), false);

  // A token answers nothing: its name is there, and no amount.
  down.length = 0;
  const code = await ask("eth_getCode", WETH, "latest");
  await ask("anvil_setCode", WETH, "0x");
  await page.locator("#held button", { hasText: "Try again" }).click();
  await page.waitForTimeout(100);
  await me.settled();
  assert.match((await me.held()).join("\n"), /WETH on Base\s+Can’t be read/);
  await ask("anvil_setCode", WETH, code);

  // Only the networks' servers were asked.
  assert.deepEqual(
    [...new Set(asked)].sort(),
    [BASE, ...Object.keys(IDS)].sort(),
  );
});

test("uses an own server, and only that one", async () => {
  const wallet = await protectedWallet();
  const { me, page, asked } = await visit(wallet);
  const save = async (network, url) => {
    await page.locator("#own-server").click();
    await me.sheet.getByLabel("Network").selectOption({ label: network });
    await me.sheet.getByLabel("Address").fill(url);
    await page.locator("#sheet .primary").click();
  };
  await save("Base", "http://example.com/rpc");
  assert.equal(await me.status(), "It has to start with https://.");
  await page.locator("#sheet .buttons button").first().click();
  // The copy itself, without anything in between, and the wrong one for
  // another network.
  for (const network of ["Base", "Ethereum"]) {
    await Promise.all([page.waitForEvent("load"), save(network, COPY)]);
  }
  asked.length = 0;
  await page.unrouteAll();
  await page.route(
    (url) => url.origin !== new URL(at.url).origin && url.origin !== COPY,
    async (route) => {
      const { host } = new URL(route.request().url());
      asked.push(host);
      const { method, params } = route.request().postDataJSON();
      const answer = await servers()(host, method, params);
      await route.fulfill({
        json: { jsonrpc: "2.0", id: 1, ...answer },
        headers: { "access-control-allow-origin": "*" },
      });
    },
  );
  await me.connect("Rabby");
  await me.openFile(wallet.file);
  assert.match(await me.row("USDC").innerText(), /5,009/);
  assert.match(
    (await me.notes()).join("\n"),
    /The server for Ethereum is for another network\./,
  );
  assert(
    !asked.includes(BASE) && !asked.includes("ethereum-rpc.publicnode.com"),
  );
  const blocked = await page.evaluate(
    async (urls) => {
      const tried = [];
      for (const url of urls) {
        tried.push(
          await fetch(url).then(
            () => "open",
            () => "blocked",
          ),
        );
      }
      return tried;
    },
    ["https://example.com/", `https://${BASE}/`, "http://127.0.0.1:1/"],
  );
  assert.deepEqual(blocked, ["blocked", "blocked", "blocked"]);
  assert(!asked.includes("example.com") && !asked.includes(BASE));
});

/** A token that says it has a million units, and answers "no" to a transfer. */
const REFUSES =
  "0x60003560e01c" +
  "8063313ce56714602e57" +
  "806370a0823114603957" +
  "806395d89b4114604657" +
  "600060005260206000f3" +
  "5b600660005260206000f3" +
  "5b620f424060005260206000f3" +
  "5b6020600052600360205262" +
  "4e4f54" +
  "60e81b60405260606000f3";

test("says that money left only when the balance went down", async () => {
  const its = await protectedWallet();
  const token = "0x00000000000000000000000000000000000f0f0f";
  await ask("anvil_setCode", token, REFUSES);
  const { me } = await visit(its);
  await me.openFile({ ...its.file, tokens: [{ chain: 8453, address: token }] });
  await me.row("NOT").first().getByRole("button").click();
  await me.next("Continue");
  await me.next("Sign");
  await me.next("Send");
  assert.equal(
    await me.status(),
    "Check the balance, the token did not confirm it.",
  );
});

test("doesn't run inside another page", async () => {
  const page = await at.browser.newPage();
  await page.setContent(`<iframe src="${at.url}"></iframe>`);
  const inside = page.frameLocator("iframe");
  await inside.locator("body", { hasText: "in its own tab" }).waitFor();
  assert.equal(
    await inside.locator("body").innerText(),
    "Open this page in its own tab.",
  );
  assert.equal(await inside.locator("button").count(), 0);
  await page.close();
});
