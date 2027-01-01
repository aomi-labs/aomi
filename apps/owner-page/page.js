// The page an owner uses when Aomi is not there. It has no server of its own
// and loads nothing: open the folder from a disk or any static host.
//
// The chain decides what is shown. An address from a file, from the search or
// typed by hand is only a place to look at: a wallet appears when the chain
// says that the connected owner owns it. Everything that gets signed is built
// in evm.js and solana.js, from what was read there and what was typed here.

// Inside another page, that one could draw over what is signed here.
if (window.top !== window) {
  document.body.textContent = "Open this page in its own tab.";
  throw new Error("This page doesn't run in a frame.");
}

const byId = (id) => document.getElementById(id);
const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const names = (some) => [...new Set(some)].join(", ");

/** An element with children. Text is always text, never markup. */
function put(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((child) => child != null));
  return node;
}
function button(label, press, className = "") {
  const node = put("button", className, label);
  node.type = "button";
  node.addEventListener("click", () => void press(node));
  return node;
}
function addressText(address, whole) {
  const node = put("span", "quiet address", whole ? address : short(address));
  node.title = address;
  return node;
}

// -------------------------------------------------------------- what we know

/** The wallets of this browser by id. One with an `address` is connected. */
const owners = new Map();
const connected = (kind) =>
  [...owners.values()].filter((one) => one.address && one.kind === kind);

/** Places to look at. None of them is believed. */
const hints = {
  /** EVM address to whether it is an app wallet, if somebody said so. */
  evm: new Map(),
  /** Swig accounts, and Solana addresses whose transactions name one. */
  solana: new Set(),
  /** [network id, [symbol, address, decimals]] */
  tokens: [],
};

/** What the chains said last. */
let known = nothing();
function nothing() {
  return {
    wallets: [],
    /** Lines under the list: what this page can't do, and why. */
    notes: new Set(),
    busy: false,
    reading: new Set(),
    /** Network name to what went wrong. */
    unread: new Map(),
    unsearched: new Set(),
    /** Address to the networks where somebody else owns it. */
    foreign: new Map(),
    /** Address to the networks where it holds money and no wallet is made. */
    unmade: new Map(),
  };
}

/** Wallets whose access ended while this page was open, as the chain said. */
const ended = new Set();
const keyOf = ({ chain, address }) => `${chain.id}:${address}`;

// -------------------------------------------------------------------- reading

let round = 0;
async function load() {
  const mine = ++round;
  const read = nothing();
  read.busy = true;
  known = read;
  const tell = () => mine === round && show();
  const each = (chain, work) => {
    read.reading.add(chain.name);
    return work()
      .catch((error) => read.unread.set(chain.name, said(error)))
      .finally(() => {
        read.reading.delete(chain.name);
        tell();
      });
  };
  const evm = connected("evm").map(async (owner) => {
    const places = new Map(hints.evm);
    const able = new Set();
    // The same wallet has the same address everywhere, so look first and
    // then read each address on every network.
    await Promise.all(
      EVM_CHAINS.map((chain) =>
        each(chain, async () => {
          await checkEvm(chain);
          able.add(chain);
          try {
            for (const { address, app } of await findEvm(
              chain,
              owner.address,
            )) {
              places.set(address, app);
            }
          } catch (error) {
            if (!error.refused) throw error;
            read.unsearched.add(chain.name);
          }
        }),
      ),
    );
    await Promise.all(
      [...able].map((chain) =>
        each(chain, async () => {
          for (const [address, app] of places) {
            await loadEvm(read, chain, owner, address, app);
          }
        }),
      ),
    );
  });
  const solana = connected("solana").map((owner) =>
    each(SOLANA, () => loadSolana(read, owner)),
  );
  tell();
  await Promise.all([...evm, ...solana]);
  read.busy = false;
  tell();
}

/** Adds to the list a map keeps under `key`. */
const mark = (map, key, one) => map.set(key, [...(map.get(key) ?? []), one]);

const tokensOf = (chain) => [
  ...chain.tokens.map((token) => [...token, true]),
  ...hints.tokens
    .filter(([id]) => id === chain.id)
    .map(([, token]) => [...token, false]),
];

async function loadEvm(read, chain, owner, address, app) {
  const found = await readEvm(chain, address, owner.address);
  if (found.state === "unknown") {
    read.notes.add(`${short(address)} on ${chain.name} is no agent wallet.`);
    return;
  }
  if (found.state === "foreign") {
    mark(read.foreign, address, chain.name);
    return;
  }
  const holdings = await Promise.all(
    [[chain.coin, null, 18, true], ...tokensOf(chain)].map(
      async ([symbol, token, decimals, listed]) => ({
        symbol,
        token,
        decimals,
        listed,
        stays: 0n,
        amount: await readBalance(chain, address, token).catch(() => null),
      }),
    ),
  );
  if (found.state === "none") {
    if (holdings.some(({ amount }) => amount)) {
      mark(read.unmade, address, chain.name);
    }
    return;
  }
  read.wallets.push({ ...found, chain, owner, address, app, holdings });
}

async function loadSolana(read, owner) {
  await checkSolana();
  // A public server keeps the newest transactions only, and doesn't say so.
  read.unsearched.add(SOLANA.name);
  const places = new Set(hints.solana);
  const look = [owner.address];
  for (const hint of hints.solana) {
    const [account] = await accounts([hint]);
    if (!account || account.owner === SYSTEM) look.push(hint);
    else if (account.owner !== SWIG) {
      read.notes.add(`${short(hint)} on Solana is no agent wallet.`);
    }
  }
  for (const address of look) {
    try {
      for (const account of await findSolana(address)) places.add(account);
    } catch (error) {
      if (!error.refused) throw error;
    }
  }
  const mints = tokensOf(SOLANA);
  for (const place of places) {
    const found = await readSolana(place, owner.address);
    if (found.state === "foreign" && hints.solana.has(place)) {
      mark(read.foreign, place, SOLANA.name);
    }
    if (found.state !== "ours") continue;
    const [sol, { tokens, all }] = await Promise.all([
      readSol(found.address),
      readSolanaTokens(
        found.address,
        mints.map(([, mint]) => mint),
      ),
    ]);
    if (!all) {
      read.notes.add(
        "Solana’s server doesn’t list tokens. Only common ones are shown.",
      );
    }
    const holdings = [
      { ...sol, symbol: SOLANA.coin, token: null, decimals: 9, listed: true },
      ...tokens.map((held) => {
        const named = mints.find(([, mint]) => mint === held.token);
        const symbol = named?.[0] ?? short(held.token);
        return { ...held, symbol, listed: named?.at(-1) ?? false, stays: 0n };
      }),
    ];
    read.wallets.push({ ...found, chain: SOLANA, owner, holdings });
  }
}

/** Words for an error. A wallet's own are shown as they are. */
function said(error) {
  if (error instanceof Problem) return error.message;
  if (error?.code === 4001) return "You said no in your wallet.";
  return String(error?.message ?? error).slice(0, 200);
}

// -------------------------------------------------------------------- showing

function show() {
  const { wallets, busy, reading, unread, unsearched } = known;
  const { foreign, unmade, notes } = known;
  const any = [...owners.values()].some(({ address }) => address);

  byId("wallets").replaceChildren(
    ...(owners.size
      ? [...owners.values()].map(ownerRow)
      : [put("li", "quiet", "No wallet in this browser.")]),
  );
  byId("add").hidden = !any;

  const rows = holdingRows();
  const empty = !any
    ? "Connect the owner first."
    : busy
      ? null
      : wallets.length
        ? "Nothing in it."
        : "No wallet of this owner found.";
  byId("held").replaceChildren(
    ...rows,
    ...(busy
      ? [put("li", "quiet", `Reading ${names(reading) || "the chains"}…`)]
      : []),
    ...(unread.size
      ? [
          put(
            "li",
            "",
            put("span", "", names(unread.keys())),
            put("span", "quiet", "Can’t be read"),
            button("Try again", load, "side"),
          ),
        ]
      : []),
    ...(!rows.length && !unread.size && empty
      ? [put("li", "quiet", empty)]
      : []),
  );
  byId("add-token").hidden = !wallets.length;

  const lines = [...unread.values(), ...notes];
  for (const [address, chains] of busy ? [] : foreign) {
    lines.push(
      `${short(address)} on ${names(chains)} has another owner. Without protection that is Aomi’s key, and this page can’t move its money.`,
    );
  }
  for (const [address, chains] of busy ? [] : unmade) {
    const where = `${short(address)} on ${names(chains)}`;
    // An agent wallet starts with Aomi's key, on every network anew.
    lines.push(
      wallets.some((wallet) => wallet.address === address && !wallet.app)
        ? `${where} holds money but was never used there. Only Aomi’s key can move it.`
        : `${where} holds money, but nothing there says whose it is.`,
    );
  }
  if (unsearched.size && !busy) {
    lines.unshift(
      "Public servers may not find every wallet of an owner. If one is missing, open the file from Aomi or type its address.",
    );
  }
  byId("notes").replaceChildren(
    ...lines.map((line) => put("li", "quiet", line)),
  );
  showEnd();
}

function ownerRow(owner) {
  const row = put("li");
  row.dataset.wallet = owner.name;
  // Only pictures that come with the wallet: a link would tell someone.
  if (owner.icon?.startsWith("data:image/")) {
    const icon = put("img");
    icon.alt = "";
    icon.src = owner.icon;
    row.append(icon);
  }
  row.append(put("span", "name", owner.name));
  if (!owner.address) {
    row.append(button("Connect", (node) => connect(owner, node), "side"));
    return row;
  }
  row.append(addressText(owner.address));
  const owns = [
    ...new Set(
      known.wallets
        .filter((wallet) => wallet.owner === owner && !wallet.app)
        .map(({ address }) => address),
    ),
  ];
  if (owns.length) {
    const side = put("span", "side quiet", "Owns ");
    side.append(owns.length === 1 ? short(owns[0]) : `${owns.length} wallets`);
    side.title = owns.join("\n");
    row.append(side);
  }
  return row;
}

/** One row for each token, over all networks and wallets. */
function holdingRows() {
  const rows = new Map();
  const unread = new Map();
  // An app wallet is empty between trades, so it comes last.
  const wallets = [...known.wallets].sort(
    (a, b) => Number(a.app ?? false) - Number(b.app ?? false),
  );
  for (const wallet of wallets) {
    for (const held of wallet.holdings) {
      if (held.amount === null) {
        mark(unread, wallet.chain.name, held.symbol);
        continue;
      }
      if (held.amount === 0n) continue;
      // Anyone can name a token USDC. Only the ones we list share a row.
      const key = held.listed ? held.symbol : `${keyOf(wallet)}:${held.token}`;
      mark(rows, key, { ...held, wallet });
    }
  }
  return [
    ...[...rows.values()].map((some) => {
      const sum = some.reduce(
        (all, { amount, decimals }) =>
          all + amount * 10n ** BigInt(36 - decimals),
        0n,
      );
      const [{ symbol, token, listed }] = some;
      const row = put(
        "li",
        "",
        put("span", "name", symbol),
        listed ? null : addressText(token),
        put(
          "span",
          "quiet",
          names(some.map(({ wallet }) => wallet.chain.name)),
        ),
        put("span", "side", showAmount(sum, 36)),
        button("Take out", () => takeOut(some)),
      );
      row.dataset.token = symbol;
      return row;
    }),
    ...[...unread].map(([name, symbols]) =>
      put(
        "li",
        "",
        put("span", "", `${names(symbols)} on ${name}`),
        put("span", "quiet", "Can’t be read"),
        button("Try again", load, "side"),
      ),
    ),
  ];
}

// ------------------------------------------------------------------- the sheet

const sheet = byId("sheet");
const closeSheet = () => sheet.close();
/** Something already happened on a chain: read again when the sheet closes. */
let moved = false;
sheet.addEventListener("close", () => {
  if (moved) void load();
  moved = false;
});
const facts = (lines) =>
  put(
    "dl",
    "",
    ...lines.flatMap(([name, value]) => [
      put("dt", "quiet", name),
      put("dd", "", value),
    ]),
  );
function openSheet(title, ...parts) {
  const heading = put("h2", "", title);
  sheet.replaceChildren(heading, ...parts);
  if (!sheet.open) sheet.showModal();
}
function field(label, control) {
  return put("label", "", put("span", "quiet", label), control);
}
function input(value = "", placeholder = "") {
  const node = put("input");
  node.type = "text";
  node.value = value;
  node.placeholder = placeholder;
  node.autocomplete = "off";
  node.spellcheck = false;
  return node;
}
function choice(options) {
  const node = put("select");
  options.forEach((label, at) => node.append(new Option(label, String(at))));
  return node;
}
/** Fields and one button. `go` throws a Problem to keep the sheet open. */
function form(title, fields, label, go) {
  const answer = put("p", "danger-text");
  answer.setAttribute("role", "status");
  openSheet(
    title,
    ...fields,
    answer,
    put(
      "div",
      "buttons",
      button("Cancel", closeSheet),
      button(
        label,
        async (node) => {
          node.disabled = true;
          answer.textContent = "";
          try {
            await go();
          } catch (error) {
            answer.textContent = said(error);
          }
          node.disabled = false;
        },
        "primary",
      ),
    ),
  );
}

/**
 * Steps the owner presses one by one. None starts by itself, and one that
 * failed can be pressed again. The last one may say how it ended.
 */
function openSteps(title, lines, steps, done = "") {
  const items = steps.map(({ words }) => put("li", "", words));
  const answer = put("p", "");
  answer.setAttribute("role", "status");
  let at = 0;
  const cancel = button("Cancel", closeSheet);
  const next = button(
    steps[0].label,
    async () => {
      next.disabled = true;
      answer.className = "quiet";
      answer.textContent = steps[at].waits;
      try {
        done = (await steps[at].run()) ?? done;
        items[at].className = "done";
        at++;
        moved = true;
        answer.textContent = "";
      } catch (error) {
        answer.className = "danger-text";
        answer.textContent = said(error);
      }
      next.disabled = false;
      if (at < steps.length) {
        items[at].className = "now";
        next.textContent = steps[at].label;
        return;
      }
      answer.className = "";
      answer.textContent = done;
      next.remove();
      cancel.textContent = "Close";
      moved = false;
      void load();
    },
    "primary",
  );
  items[0].className = "now";
  openSheet(
    title,
    facts(lines),
    put("ol", "", ...items),
    answer,
    put("div", "buttons", cancel, next),
  );
}

// ------------------------------------------------------------------- take out

const placeOf = ({ wallet }) =>
  `${wallet.chain.name} · ${short(wallet.address)}`;

function takeOut(some) {
  const from = choice(some.map(placeOf));
  const amount = input();
  const to = input();
  const left = put("p", "quiet");
  const fill = () => {
    const held = some[Number(from.value)];
    const most = held.amount > held.stays ? held.amount - held.stays : 0n;
    amount.value = showAmount(most, held.decimals);
    to.value = held.wallet.owner.address;
    left.textContent = held.stays
      ? `${showAmount(held.stays, held.decimals)} ${held.symbol} has to stay.`
      : "";
  };
  from.addEventListener("change", fill);
  fill();
  form(
    `Take out ${some[0].symbol}`,
    [
      some.length > 1 ? field("From", from) : "",
      field("Amount", amount),
      field("To", to),
      left,
    ],
    "Continue",
    async () => {
      const held = some[Number(from.value)];
      const units = readAmount(amount.value, held.decimals);
      if (!units) throw new Problem("That is no amount.");
      if (units > held.amount - held.stays) {
        throw new Problem("That is more than can leave.");
      }
      const receiver = await recipient(held, to.value);
      confirmTakeOut(held, units, receiver);
    },
  );
}

/** Who gets it, as the chain writes it. Refuses what would lose the money. */
async function recipient({ wallet, token }, text) {
  if (wallet.chain === SOLANA) {
    const bytes = fromBase58(text);
    if (!bytes) throw new Problem("That is no Solana address.");
    const address = toBase58(bytes);
    const [account] = await accounts([address]);
    if (address === SYSTEM || (account && account.owner !== SYSTEM)) {
      throw new Problem("That is no wallet. Type the address of a wallet.");
    }
    if (address === wallet.address) throw new Problem("It is there already.");
    return address;
  }
  const address = evmAddress(text);
  if (!address) throw new Problem("That address is wrong.");
  if (BigInt(address) < 2n ** 32n || BigInt(address) === BigInt(token ?? 0)) {
    throw new Problem("That is no wallet. Type the address of a wallet.");
  }
  if (address === wallet.address) throw new Problem("It is there already.");
  return address;
}

function confirmTakeOut(held, amount, to) {
  const { wallet, symbol, token, decimals } = held;
  const { chain, owner, address } = wallet;
  const what = `${showAmount(amount, decimals)} ${symbol}`;
  const own =
    to === owner.address ? `${owner.name}, the owner` : "Not the owner";
  const lines = [
    ["Leaves", what],
    ...(held.listed ? [] : [["Token", addressText(token, true)]]),
    ["Network", chain.name],
    ["From", addressText(address, true)],
    ["To", put("span", "", addressText(to, true), ` ${own}`)],
  ];
  const waits = `Look at ${owner.name}.`;
  if (chain === SOLANA) {
    const run = leaving(held, amount, what, async () =>
      sendSolana(
        owner,
        await solanaPayment(wallet, owner.address, { held, to, amount }),
      ),
    );
    const words = `Sign and send with SOL of ${owner.name}`;
    const step = { words, label: "Sign and send", waits, run };
    openSteps("Check and sign", lines, [step]);
    return;
  }
  let signed;
  const send = sendStep(chain, owner, () => signed);
  openSteps("Check and sign", lines, [
    {
      words: `Sign that ${what} leave the wallet`,
      label: "Sign",
      waits,
      run: async () => {
        await checkFee(chain, owner);
        const calls = [payment({ token, to, amount })];
        signed = [await signEvm(chain, owner, address, calls)];
      },
    },
    { ...send, run: leaving(held, amount, what, send.run) },
  ]);
}

/**
 * Runs `run`, and says that it left only when the balance says so: a token can
 * answer "no" while the operation around it still counts as done.
 */
function leaving(held, amount, what, run) {
  const { chain, address } = held.wallet;
  const balance = () =>
    chain === SOLANA
      ? readHeld(address, held)
      : readBalance(chain, address, held.token);
  return async () => {
    const before = await balance();
    await run();
    // A token with interest grows a little meanwhile.
    const grown = before / 1_000_000n + 2n;
    // A public server can be a block behind.
    for (let tries = 0; tries < 10; tries++) {
      const now = await balance().catch(() => before);
      if (now < before && before - now + grown >= amount) {
        return `${what} left the wallet.`;
      }
      await pause(1500);
    }
    return "Check the balance, the token did not confirm it.";
  };
}

const sendStep = (chain, owner, signed, after = async () => undefined) => ({
  words: `Send it with ${chain.coin} of ${owner.name}`,
  label: "Send",
  waits: `Look at ${owner.name}. Then it takes a moment.`,
  run: async () => {
    const hash = await sendEvm(chain, owner, signed());
    await landedEvm(chain, hash, signed());
    await after();
  },
});

// ---------------------------------------------------------- end Aomi's access

/** The wallets of one owner on one network that still need it. */
function open() {
  const groups = new Map();
  for (const wallet of known.wallets) {
    const over =
      wallet.chain === SOLANA
        ? wallet.shared || !wallet.roles.length
        : ended.has(keyOf(wallet));
    if (over) continue;
    const key = `${wallet.chain.id}:${wallet.owner.address}`;
    mark(groups, key, wallet);
  }
  return [...groups.values()];
}

/**
 * Networks with fewer app wallets than agent wallets. Each agent wallet has
 * one, and the access ends only when both numbers moved on.
 */
function withoutAppWallet() {
  const missing = [];
  for (const chain of EVM_CHAINS) {
    for (const owner of connected("evm")) {
      const here = known.wallets.filter(
        (wallet) => wallet.chain === chain && wallet.owner === owner,
      );
      const agents = here.filter(({ app }) => app === false).length;
      if (here.length && here.length < 2 * Math.max(1, agents)) {
        missing.push(chain.name);
      }
    }
  }
  return missing;
}

function showEnd() {
  const { wallets, busy, unread } = known;
  const groups = open();
  const missing = withoutAppWallet();
  const shared = wallets.filter((wallet) => wallet.shared);
  const signatures = groups.map(
    (some) =>
      `${some[0].chain.name} ${some.length} signature${some.length > 1 ? "s" : ""}`,
  );
  const others = wallets.some((wallet) => wallet.others);
  const finished =
    wallets.length > 0 && !groups.length && !busy && !shared.length;
  const lines = [
    finished
      ? "Its key can’t use the wallets shown here anymore."
      : "Its key can’t use this wallet anymore.",
    signatures.length ? `${signatures.join(", ")}.` : "",
  ];
  byId("end-says").textContent = lines.filter(Boolean).join(" ");
  byId("end").textContent =
    finished && !others && !missing.length && !unread.size
      ? "Aomi’s access ended"
      : "End Aomi’s access";
  const more = [];
  if (missing.length) {
    more.push(
      `The app wallet on ${names(missing)} isn’t known here. Open the file from Aomi, so that its access ends too.`,
    );
  }
  for (const { address } of shared) {
    more.push(
      `Protection was never finished for ${short(address)}: Aomi’s key owns it too, and only Aomi can end that. Take the money out.`,
    );
  }
  if (others) {
    more.push("Something else than Aomi’s key may use a wallet too.");
  }
  byId("end-more").replaceChildren(
    ...more.map((line) => put("li", "quiet", line)),
  );
  byId("end-access").hidden = finished;
  byId("end-access").disabled = !groups.length || busy;
}

function endAccess() {
  const groups = open();
  const steps = groups.flatMap((some) => {
    const [{ chain, owner }] = some;
    const waits = `Look at ${owner.name}.`;
    if (chain === SOLANA) {
      return some.map((wallet) => ({
        words: `Solana: take every role of ${short(wallet.address)} that isn’t yours`,
        label: "Sign on Solana",
        waits: `${waits} Then it takes a moment.`,
        run: async () => {
          const now = await readSolana(wallet.account, owner.address);
          if (now.state !== "ours") throw new Problem("Read again first.");
          if (now.roles.length) {
            await sendSolana(owner, solanaEnding(now, owner.address));
          }
          await settled(async () => {
            const then = await readSolana(
              wallet.account,
              owner.address,
              "finalized",
            );
            return then.state === "ours" && !then.roles.length;
          }, chain);
        },
      }));
    }
    const signed = new Map();
    return [
      ...some.map((wallet) => ({
        words: `${chain.name}: end what you signed for Aomi’s key, for ${wallet.app ? "the app wallet" : "the wallet"} ${short(wallet.address)}`,
        label: `Sign on ${chain.name}`,
        waits,
        run: async () => {
          await checkFee(chain, owner);
          signed.set(
            wallet,
            await signEvm(chain, owner, wallet.address, ending()),
          );
        },
      })),
      {
        ...sendStep(
          chain,
          owner,
          () => [...signed.values()],
          async () => {
            for (const wallet of some) {
              await settled(
                async () =>
                  (await readNumber(chain, wallet.address)) > wallet.number,
                chain,
              );
              ended.add(keyOf(wallet));
            }
          },
        ),
        words: `${chain.name}: send it with ${chain.coin} of ${owner.name}`,
      },
    ];
  });
  openSteps(
    "End Aomi’s access",
    [
      ["Leaves", "Nothing. No money moves."],
      ["Networks", names(groups.map(([{ chain }]) => chain.name))],
    ],
    steps,
    "The chain says Aomi’s key has no access to these wallets.",
  );
}

/** It happened when the chain says so, and not before. */
async function settled(isSo, chain) {
  for (let tries = 0; tries < 40; tries++) {
    if (await isSo()) return;
    await pause(1500);
  }
  throw new Problem(`${chain.name} doesn’t show it yet. Press again.`);
}

// ------------------------------------------------------ files, tokens, servers

/** Only addresses are taken from a file, and each is only looked at. */
function addHint(text, app) {
  const evm = evmAddress(String(text));
  if (evm) {
    if (!hints.evm.has(evm) || app !== undefined) hints.evm.set(evm, app);
    return true;
  }
  if (!fromBase58(String(text))) return false;
  hints.solana.add(String(text).trim());
  return true;
}

async function openFile(file) {
  let found = 0;
  try {
    if (file.size > 1_000_000) throw new Error("too large");
    const { wallets = [], tokens = [] } = JSON.parse(await file.text());
    for (const { address, app_wallet: app, swig } of wallets) {
      // On Solana the account says everything, its address nothing.
      found += addHint(swig ?? address, app ? false : undefined);
      if (app) found += addHint(app, true);
    }
    for (const { chain, address } of tokens) {
      await addToken(chain, address).catch(() => undefined);
    }
  } catch {
    found = 0;
  }
  byId("said").textContent = found ? "" : "No wallet in that file.";
  if (found) await load();
}

async function addToken(id, text) {
  const chain = [...EVM_CHAINS, SOLANA].find((one) => one.id === id);
  if (!chain) throw new Problem("That network isn’t here.");
  let token;
  if (chain === SOLANA) {
    if (!fromBase58(text)) throw new Problem("That is no Solana address.");
    token = [short(text.trim()), text.trim()];
  } else {
    const address = evmAddress(text);
    if (!address) throw new Problem("That address is wrong.");
    token = await readToken(chain, address);
  }
  if (!tokensOf(chain).some(([, address]) => address === token[1])) {
    hints.tokens.push([chain.id, token]);
  }
}

function tokenSheet() {
  const chains = [...new Set(known.wallets.map(({ chain }) => chain))];
  const on = choice(chains.map(({ name }) => name));
  const address = input();
  form(
    "Add token",
    [field("Network", on), field("Address", address)],
    "Add",
    async () => {
      await addToken(chains[Number(on.value)].id, address.value);
      closeSheet();
      await load();
    },
  );
}

function serverSheet() {
  const chains = [...EVM_CHAINS, SOLANA];
  const on = choice(chains.map(({ name }) => name));
  const url = input("", "https://");
  const fill = () => {
    url.value = ownServers()[chains[Number(on.value)].id] ?? "";
  };
  on.addEventListener("change", fill);
  fill();
  form(
    "Use my own server",
    [field("Network", on), field("Address", url)],
    "Save",
    async () => {
      const own = ownServers();
      const { id } = chains[Number(on.value)];
      const typed = url.value.trim();
      if (typed && !serverAddress(typed)) {
        throw new Problem("It has to start with https://.");
      }
      if (typed) own[id] = typed;
      else delete own[id];
      localStorage.setItem(OWN_SERVERS, JSON.stringify(own));
      // Which servers the page may ask is set once, when it opens.
      location.reload();
    },
  );
}

byId("end-access").addEventListener("click", endAccess);
byId("own-server").addEventListener("click", serverSheet);
byId("add-token").addEventListener("click", tokenSheet);
byId("open-file").addEventListener("click", () => byId("file").click());
byId("file").addEventListener("change", ({ target }) => {
  const [file] = target.files;
  target.value = "";
  if (file) void openFile(file);
});
byId("add").addEventListener("submit", (event) => {
  event.preventDefault();
  const typed = byId("address");
  const good = addHint(typed.value);
  byId("said").textContent = good ? "" : "That address is wrong.";
  if (!good) return;
  typed.value = "";
  void load();
});

// ------------------------------------------------- the wallets of this browser

async function connect(owner, node) {
  node.disabled = true;
  byId("said").textContent = "";
  try {
    const address = await owner.connect();
    if (!address) byId("said").textContent = `${owner.name} gave no account.`;
    else {
      owner.address = address;
      await load();
      return;
    }
  } catch {
    byId("said").textContent = `${owner.name} did not connect.`;
  }
  show();
}

/** Another account was chosen in the wallet: ask for it again. */
function forget(owner) {
  if (!owner.address) return;
  owner.address = undefined;
  void load();
}

/** The account a wallet has open. Some write it in capitals of their own. */
const fromWallet = ([active]) => evmAddress((active ?? "").toLowerCase());

// EVM wallets announce themselves (EIP-6963).
window.addEventListener("eip6963:announceProvider", ({ detail }) => {
  const { info, provider } = detail ?? {};
  if (!info?.uuid || owners.has(info.uuid)) return;
  const owner = {
    kind: "evm",
    name: String(info.name),
    icon: info.icon,
    provider,
    connect: async () =>
      fromWallet(await provider.request({ method: "eth_requestAccounts" })),
  };
  owners.set(info.uuid, owner);
  provider.on?.("accountsChanged", (active) => {
    if (fromWallet(active) !== owner.address) forget(owner);
  });
  show();
});
window.dispatchEvent(new Event("eip6963:requestProvider"));

// Solana wallets register themselves (Wallet Standard).
const MAINNET = "solana:mainnet";
const register = (...found) => {
  for (const wallet of found) {
    const opens = wallet.features["standard:connect"]?.connect;
    const signs = wallet.features["solana:signTransaction"]?.signTransaction;
    const id = `solana:${wallet.name}`;
    if (!wallet.chains.includes(MAINNET) || !opens || !signs) continue;
    if (owners.has(id)) continue;
    let account;
    const owner = {
      kind: "solana",
      name: wallet.name,
      icon: wallet.icon,
      connect: async () => {
        account = (await opens()).accounts.find(({ chains }) =>
          chains.includes(MAINNET),
        );
        return account?.address;
      },
      sign: async (transaction) => {
        const question = { account, transaction, chain: MAINNET };
        const [{ signedTransaction }] = await signs(question);
        return signedTransaction;
      },
    };
    owners.set(id, owner);
    wallet.features["standard:events"]?.on("change", ({ accounts: now }) => {
      if (now && !now.some(({ address }) => address === owner.address)) {
        forget(owner);
      }
    });
  }
  show();
  return () => undefined;
};
const api = Object.freeze({ register });
window.addEventListener("wallet-standard:register-wallet", ({ detail }) =>
  detail(api),
);
window.dispatchEvent(
  new CustomEvent("wallet-standard:app-ready", { detail: api }),
);

show();
