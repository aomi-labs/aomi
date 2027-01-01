// The page outside Aomi on a local copy of Solana. See run.mjs.
import assert from "node:assert/strict";
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { after, before, test } from "node:test";

import { openBrowser, openPage, owner, rpc } from "./browser.mjs";
import { savedFile } from "./recovery.mjs";

const COPY = process.env.SOLANA_COPY;
const SOLANA = "solana-rpc.publicnode.com";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const PYUSD = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const SWIG = "swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB";
const SYSTEM = "11111111111111111111111111111111";

// Bytes and addresses the page's own way; what it signs is checked by Solana.
const folder = resolve(import.meta.dirname, "../../apps/owner-page");
const { fromBase58, toBase58, tokenAccount, transaction, asWallet } =
  new Function(
    `${["bytes.js", "solana.js"].map((name) => readFileSync(resolve(folder, name), "utf8")).join("\n")}
  return { fromBase58, toBase58, tokenAccount, transaction, asWallet };`,
  )();

const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const ask = (method, ...params) => rpc(COPY, method, params);
const usdc = (amount) => amount * 1_000_000;
const u16 = (value) => [value & 255, value >> 8];
const u32 = (value) => [...u16(value & 65535), ...u16(value >>> 16)];
const u64 = (value) => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(value));
  return [...bytes];
};

function newKey() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ type: "spki", format: "der" }).subarray(-32);
  return { privateKey, address: toBase58(new Uint8Array(raw)) };
}
function signed(key, bytes) {
  const all = Uint8Array.from(bytes);
  assert.equal(all[0], 1, "one signature, the owner's");
  all.set(sign(null, all.subarray(65), key.privateKey), 1);
  return all;
}

/** A transaction by `key` alone. What the chain said against it, if anything. */
async function send(key, instructions) {
  const { value } = await ask("getLatestBlockhash");
  const bytes = signed(
    key,
    transaction(key.address, instructions, value.blockhash),
  );
  const signature = await ask(
    "sendTransaction",
    Buffer.from(bytes).toString("base64"),
    {
      encoding: "base64",
      skipPreflight: true,
    },
  );
  for (;;) {
    const { value: statuses } = await ask("getSignatureStatuses", [signature]);
    if (statuses[0]) return statuses[0].err;
    await new Promise((done) => setTimeout(done, 100));
  }
}

const giveSol = (to, lamports) => ask("surfnet_setAccount", to, { lamports });
const give = (to, amount, mint = USDC, program = TOKEN) =>
  ask("surfnet_setTokenAccount", to, mint, { amount }, program);
const sol = async (who) => (await ask("getBalance", who)).value;
async function holds(who, mint = USDC, program = TOKEN) {
  const place = await tokenAccount(who, mint, program);
  const { value } = await ask("getAccountInfo", place, {
    encoding: "jsonParsed",
  });
  return Number(value?.data.parsed.info.tokenAmount.amount ?? 0);
}

const ALL = [7, 0, 0, 0, 8, 0, 0, 0];
/** Roles of Aomi's key as the rules write them: a program, and how much. */
const program = (address) => [3, 0, 32, 0, 40, 0, 0, 0, ...fromBase58(address)];

function swigAddress(text, bytes) {
  for (let bump = 255; ; bump--) {
    const hash = createHash("sha256");
    for (const part of [
      Buffer.from(text),
      bytes,
      [bump],
      fromBase58(SWIG),
      Buffer.from("ProgramDerivedAddress"),
    ]) {
      hash.update(Uint8Array.from(part));
    }
    const found = new Uint8Array(hash.digest());
    // Swig itself refuses a bump that isn't the right one.
    if (!onCurve(found)) return { address: toBase58(found), bump };
  }
}
const { isKey: onCurve } = new Function(
  `${["bytes.js", "solana.js"].map((name) => readFileSync(resolve(folder, name), "utf8")).join("\n")}
  return { isKey };`,
)();

/** A wallet of Aomi's key alone. */
async function makeWallet(key) {
  await giveSol(key.address, 5_000_000_000);
  const id = new Uint8Array(randomBytes(32));
  const { address: account, bump } = swigAddress("swig", id);
  const { address, bump: second } = swigAddress(
    "swig-wallet-address",
    fromBase58(account),
  );
  const create = {
    program: SWIG,
    accounts: [
      { address: account, writes: true },
      { address: key.address, signs: true, writes: true },
      { address, writes: true },
      { address: SYSTEM },
    ],
    data: Uint8Array.from([
      ...[0, 0, 1, 0, 32, 0, bump, second],
      ...id,
      ...fromBase58(key.address),
      ...ALL,
    ]),
  };
  assert.equal(await send(key, [create]), null);
  await giveSol(address, 1_000_000_000);
  return { account, address };
}
const byRole = (wallet, key, data) => ({
  program: SWIG,
  accounts: [
    { address: wallet.account, writes: true },
    { address: key.address, signs: true, writes: true },
    { address: SYSTEM },
    { address: key.address, signs: true },
  ],
  data: Uint8Array.from([...data, 3]),
});
const addRole = (wallet, key, who, lines, count) =>
  byRole(wallet, key, [
    ...[1, 0, 32, 0],
    ...u16(lines.length),
    ...[1, 0, count, 0, 0, 0],
    ...u32(0),
    ...fromBase58(who),
    ...lines,
  ]);
const emptyFirst = (wallet, key) =>
  byRole(wallet, key, [
    ...[3, 0, 17, 0, 0, 0, 0, 0, ...u32(0), ...u32(0), 0],
    ...[1, 0, 8, 0, 16, 0, 0, 0, ...Array(8).fill(0)],
  ]);

/** The user owns it, and Aomi's key has its two roles. */
async function protectedWallet({ emptied = true } = {}) {
  const [key, user] = [newKey(), newKey()];
  const wallet = await makeWallet(key);
  const sends = [
    // As much USDC in a week, and the Token program.
    ...[1, 0, 8, 0, 16, 0, 0, 0, ...u64(1_000_000_000)],
    ...[3, 0, 32, 0, 56, 0, 0, 0, ...fromBase58(TOKEN)],
  ];
  const apps = [
    ...[1, 0, 8, 0, 16, 0, 0, 0, ...u64(1_000_000_000)],
    ...[3, 0, 32, 0, 56, 0, 0, 0, ...fromBase58(MEMO)],
  ];
  for (const lines of [apps, sends]) {
    assert.equal(
      await send(key, [addRole(wallet, key, key.address, lines, 2)]),
      null,
    );
  }
  assert.equal(
    await send(key, [addRole(wallet, key, user.address, ALL, 1)]),
    null,
  );
  if (emptied) assert.equal(await send(key, [emptyFirst(wallet, key)]), null);
  await giveSol(user.address, 1_000_000_000);
  await give(wallet.address, usdc(5000));
  return { ...wallet, key, user };
}

/** Aomi's key says something with its role for apps. */
const speaks = ({ account, address, key }, role = 1) =>
  send(key, [
    asWallet({ account, address, role }, key.address, [
      { program: MEMO, accounts: [{ address, signs: true }], data: [104, 105] },
    ]),
  ]);

const servers =
  ({ lists = true, down = false, start, changes } = {}) =>
  async (host, method, params) => {
    assert.equal(host, SOLANA);
    if (typeof down === "function" ? down() : down) return undefined;
    if (method === "getGenesisHash") {
      return {
        result: start ?? "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
      };
    }
    if (method === "getTokenAccountsByOwner" && !lists) {
      return { error: { code: -32602, message: "Request blocked" } };
    }
    try {
      const result = await ask(method, ...params);
      return { result: changes?.(method, result) ?? result };
    } catch (error) {
      return { error: { code: 3, message: error.message } };
    }
  };

let at;
before(async () => {
  at = await openBrowser();
});
after(() => at.close());

async function visit(wallet, options = {}) {
  const app = { signed: 0, refuses: false };
  const opened = await openPage(at, {
    solana: {
      address: wallet.user.address,
      sign: async (bytes) => {
        if (app.refuses) throw new Error("User rejected the request.");
        app.signed++;
        return signed(wallet.user, bytes);
      },
    },
    servers: servers(options),
    ...options,
  });
  const me = owner(opened.page);
  await me.connect("Phantom");
  return { ...opened, me, app };
}

test("finds the wallet by its owner, takes money out and ends the access", async () => {
  const wallet = await protectedWallet();
  await give(wallet.address, usdc(7), PYUSD, TOKEN_2022);
  assert.equal(await speaks(wallet), null, "the key can act before");
  const { me, app, page, errors } = await visit(wallet);
  // Only what the owner signed names it. Here that is nothing yet.
  await me.openFile(
    await savedFile(at, {
      wallets: [{ swig: wallet.account }],
      tokens: [{ chain: "solana", address: USDC }],
    }),
  );
  assert.match(
    await me.row("USDC").innerText(),
    /^USDC\s+Solana\s+5,000\s+Take out$/,
  );
  assert.match(await me.row("PYUSD").innerText(), /\s7\s/);
  assert.match(await me.row("SOL").innerText(), /\s1\s/);

  // To somebody who never had this token: the owner makes the place for it.
  const friend = newKey().address;
  await me.row("USDC").getByRole("button").click();
  await me.sheet.getByLabel("Amount").fill("1,200.5");
  const to = me.sheet.getByLabel("To");
  for (const [wrong, says] of [
    ["0x12", "That is no Solana address."],
    [USDC, "That is no wallet. Type the address of a wallet."],
    [
      await tokenAccount(wallet.address, USDC, TOKEN),
      "That is no wallet. Type the address of a wallet.",
    ],
    [wallet.address, "It is there already."],
  ]) {
    await to.fill(wrong);
    await me.next("Continue");
    assert.equal(await me.status(), says);
  }
  await to.fill(friend);
  await me.next("Continue");
  const words = await me.sheet.innerText();
  for (const part of [
    "1,200.5 USDC",
    "Solana",
    wallet.address,
    friend,
    "Not the owner",
  ]) {
    assert(words.includes(part), `${part} in ${words}`);
  }
  assert.equal(app.signed, 0);
  app.refuses = true;
  await me.next("Sign and send");
  assert.match(await me.status(), /User rejected/);
  app.refuses = false;
  await me.next("Sign and send");
  assert.equal(await me.status(), "1,200.5 USDC left the wallet.");
  assert.equal(app.signed, 1);
  assert.equal(await holds(friend), 1_200_500_000);
  assert.equal(await holds(wallet.address), 3_799_500_000);
  await me.close();

  // A token of the newer program, and all the SOL that can leave.
  for (const token of ["PYUSD", "SOL"]) {
    await me.row(token).getByRole("button").click();
    await me.next("Continue");
    await me.next("Sign and send");
    assert.match(await me.status(), /left the wallet/);
    await me.close();
  }
  assert.equal(await holds(wallet.user.address, PYUSD, TOKEN_2022), usdc(7));
  assert((await sol(wallet.address)) < 1_000_000);

  assert.match(
    await page.locator("#end-says").innerText(),
    /Solana 1 signature\./,
  );
  await page.locator("#end-access").click();
  await me.next("Sign on Solana");
  assert.match(await me.status(), /no access/);
  await me.close();
  for (const role of [0, 1, 2]) {
    assert.notEqual(await speaks(wallet, role), null, `role ${role} is over`);
  }
  assert.equal(await page.locator("#end").innerText(), "Aomi’s access ended");
  assert.match(await me.row("USDC").innerText(), /3,799\.5/);
  assert.deepEqual(errors, []);

  // The owner signed for this wallet now, so the chain alone is enough.
  const again = await visit(wallet);
  assert.match(await again.me.row("USDC").innerText(), /3,799\.5/);
  assert.equal(
    await again.page.locator("#end").innerText(),
    "Aomi’s access ended",
  );
});

test("says so when Aomi's key still owns the wallet too", async () => {
  const wallet = await protectedWallet({ emptied: false });
  const { me, page } = await visit(wallet);
  await me.add(wallet.account);
  assert.equal(await page.locator("#end-access").isEnabled(), false);
  assert.match(
    await page.locator("#end-more").innerText(),
    /Protection was never finished .* Take the money out\./,
  );
  await me.row("USDC").getByRole("button").click();
  await me.next("Continue");
  await me.next("Sign and send");
  assert.equal(await holds(wallet.user.address), usdc(5000));
});

test("shows nothing that the chain doesn't say is this owner's", async () => {
  const [mine, theirs] = [await protectedWallet(), await protectedWallet()];
  const bare = await makeWallet(newKey());
  const { me, page, app } = await visit(mine);
  await me.openFile({
    wallets: [
      { address: theirs.address, swig: theirs.account },
      { address: bare.address, swig: bare.account },
      { address: USDC },
    ],
  });
  assert.deepEqual(await me.held(), ["No wallet of this owner found."]);
  const notes = (await me.notes()).join("\n");
  for (const { account } of [theirs, bare]) {
    assert(
      notes.includes(
        `${account.slice(0, 6)}…${account.slice(-4)} on Solana has another owner. Without protection that is Aomi’s key`,
      ),
      notes,
    );
  }
  assert.equal(await page.locator("#end-access").isEnabled(), false);
  assert.equal(app.signed, 0);
  // The wallet's own address is enough: its transactions name its account.
  await me.add(mine.address);
  assert.match(await me.row("SOL").innerText(), /Solana/);
});

test("says what it can't read, and never shows it as zero", async () => {
  const wallet = await protectedWallet();
  let down = false;
  const { me, page } = await visit(wallet, { lists: false, down: () => down });
  await me.add(wallet.account);
  assert.match(await me.row("USDC").innerText(), /5,000/);
  assert.match((await me.notes()).join(), /doesn’t list tokens/);
  down = true;
  await me.add(wallet.account);
  assert.deepEqual(
    await me.held(),
    ["Solana\nCan’t be read\nTry again"].map((x) => x),
  );
  assert.equal(await page.locator("#end-access").isEnabled(), false);
  const other = await visit(wallet, {
    start: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  });
  assert.match(
    (await other.me.notes()).join(),
    /for Solana is for another network/,
  );
});

test("doesn't sign without SOL for the fee", async () => {
  const wallet = await protectedWallet();
  const { me, app } = await visit(wallet);
  await me.add(wallet.account);
  await giveSol(wallet.user.address, 0);
  await me.row("USDC").getByRole("button").click();
  await me.next("Continue");
  await me.next("Sign and send");
  assert.equal(await me.status(), "Phantom needs some SOL for the fee.");
  assert.equal(app.signed, 0);
});

test("calls no program that a server made up", async () => {
  const wallet = await protectedWallet();
  for (const lists of [true, false]) {
    let named = 0;
    const { me, app } = await visit(wallet, {
      lists,
      changes: (method, result) => {
        for (const entry of [result?.value].flat()) {
          const account = entry?.account ?? entry;
          if (account?.data?.parsed?.info?.mint !== USDC) continue;
          account.owner = MEMO;
          named++;
        }
      },
    });
    await me.add(wallet.account);
    assert(named > 0, "the server named another program");
    assert.match(await me.row("SOL").innerText(), /Take out/);
    assert.equal(await me.row("USDC").count(), 0);
    assert.equal(app.signed, 0);
  }
});
