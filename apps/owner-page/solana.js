// An agent wallet on Solana: a Swig account that keeps who may do what, and
// an address of its own with the money. Whoever holds a role with everything
// in it is an owner. Aomi's key acts through roles too, and has no access when
// it has none.

const SWIG = "swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB";
const SYSTEM = "11111111111111111111111111111111";
const TOKENS = [
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
];
const TOKEN_ACCOUNTS = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const BUDGET = "ComputeBudget111111111111111111111111111111";
/** The first block of Solana's main network. */
const SOLANA_START = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

/** What a role that may do everything says. */
const EVERYTHING = Uint8Array.of(7, 0, 0, 0, 8, 0, 0, 0);
/** What a role says that may do nothing: pay no SOL at all. */
const NOTHING = Uint8Array.of(1, 0, 8, 0, 16, 0, 0, 0, ...Array(8).fill(0));

const utf8 = (text) => new TextEncoder().encode(text);

// ------------------------------------------------------- addresses of programs

async function derived(program, seeds) {
  const all = join(
    ...seeds,
    fromBase58(program),
    utf8("ProgramDerivedAddress"),
  );
  return new Uint8Array(await crypto.subtle.digest("SHA-256", all));
}

/** Whether these bytes could be somebody's key. A program's address is not. */
function isKey(bytes) {
  const P = 2n ** 255n - 19n;
  const power = (base, by) => {
    let [result, x] = [1n, base % P];
    for (let left = by; left > 0n; left >>= 1n) {
      if (left & 1n) result = (result * x) % P;
      x = (x * x) % P;
    }
    return result;
  };
  const D = (-121665n * power(121666n, P - 2n)) % P;
  const y = fromLittle(bytes) & (2n ** 255n - 1n);
  const [above, below] = [y * y - 1n, D * y * y + 1n];
  const square = (((above * power(((below % P) + P) % P, P - 2n)) % P) + P) % P;
  return square === 0n || power(square, (P - 1n) / 2n) === 1n;
}

/** Where `owner` keeps a token, by the rule every Solana app follows. */
async function tokenAccount(owner, mint, program) {
  const seeds = [owner, program, mint].map(fromBase58);
  for (let bump = 255; bump >= 0; bump--) {
    const found = await derived(TOKEN_ACCOUNTS, [...seeds, [bump]]);
    if (!isKey(found)) return toBase58(found);
  }
  throw new Problem("No place for that token.");
}

// -------------------------------------------------------------------- reading

const fromBase64 = (text) =>
  Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));

/** In tens: public servers take no more in one question. */
async function accounts(
  addresses,
  encoding = "base64",
  commitment = "confirmed",
) {
  const read = [];
  for (let from = 0; from < addresses.length; from += 10) {
    const some = addresses.slice(from, from + 10);
    const question = [some, { encoding, commitment }];
    read.push(...(await ask(SOLANA, "getMultipleAccounts", question)).value);
  }
  return read;
}

async function checkSolana() {
  if ((await ask(SOLANA, "getGenesisHash")) !== SOLANA_START) {
    throw new Problem("The server for Solana is for another network.");
  }
  if (!globalThis.crypto?.subtle) {
    throw new Problem("Open this page over https for Solana.");
  }
}

/**
 * The Swig accounts in the newest transactions of `address`: the owner's, who
 * signed when protection was turned on, or the wallet's own.
 */
async function findSolana(address, most = 200) {
  const newest = await ask(SOLANA, "getSignaturesForAddress", [
    address,
    { limit: most },
  ]);
  const seen = new Set();
  const left = newest.filter(({ err }) => !err);
  const look = async () => {
    for (let next = left.shift(); next; next = left.shift()) {
      const shape = {
        encoding: "json",
        commitment: "confirmed",
        maxSupportedTransactionVersion: 1,
      };
      const question = [next.signature, shape];
      const tx = await ask(SOLANA, "getTransaction", question).catch(
        (error) => {
          // One it doesn't keep anymore. The others can still name the wallet.
          if (!error.refused) throw error;
        },
      );
      if (!tx) continue;
      const more = tx.meta?.loadedAddresses;
      const named = [
        ...tx.transaction.message.accountKeys,
        ...(more?.writable ?? []),
        ...(more?.readonly ?? []),
      ];
      if (named.includes(SWIG)) named.forEach((account) => seen.add(account));
    }
  };
  await Promise.all([look(), look(), look(), look()]);
  const all = [...seen];
  const read = await accounts(all);
  return all.filter((_, at) => read[at]?.owner === SWIG);
}

/**
 * What the chain says about the Swig account `account`: "none", "unknown",
 * "foreign" when `owner` has no role with everything in it, or "ours". Then
 * `others` are the roles that still let somebody else do something.
 */
async function readSolana(account, owner, commitment) {
  const [found] = await accounts([account], "base64", commitment);
  if (!found) return { state: "none" };
  const data = fromBase64(found.data[0]);
  if (found.owner !== SWIG || data[0] !== 1) return { state: "unknown" };
  // Kind, bump, id, how many roles, the next role's number, the wallet's
  // bump, 7 bytes for later. Then the roles, one after another.
  const id = data.slice(2, 34);
  const [self, wallet] = await Promise.all([
    derived(SWIG, [utf8("swig"), id, [data[1]]]),
    derived(SWIG, [
      utf8("swig-wallet-address"),
      fromBase58(account),
      [data[40]],
    ]),
  ]);
  if (toBase58(self) !== account) return { state: "unknown" };
  const roles = [];
  let at = 48;
  for (let left = Number(fromLittle(data.slice(34, 36))); left > 0; left--) {
    const read = (from, to) =>
      Number(fromLittle(data.slice(at + from, at + to)));
    const end = 48 + read(12, 16);
    const [holder, says] = [at + 16, at + 16 + read(2, 4)];
    if (end <= at || end > data.length || says > end) {
      return { state: "unknown" };
    }
    roles.push({
      id: read(8, 12),
      // 1 is a plain Solana key. Others can hold a role too.
      key: read(0, 2) === 1 ? toBase58(data.slice(holder, says)) : null,
      says: data.slice(says, end),
    });
    at = end;
  }
  const full = roles.find(
    (role) => role.key === owner && same(role.says, EVERYTHING),
  );
  if (!full) return { state: "foreign" };
  const others = roles.filter(
    (role) =>
      role.key !== owner && role.id !== full.id && !same(role.says, NOTHING),
  );
  return {
    state: "ours",
    account,
    address: toBase58(wallet),
    role: full.id,
    /** What the owner can take away. */
    roles: others.filter((role) => role.id !== 0),
    /** Swig lets nobody but its holder give up the very first role. */
    shared: others.some((role) => role.id === 0),
    // Settings after the roles, which this page doesn't know.
    others: data.length > at,
  };
}

/** The coin, and how much of it has to stay so that the address lives on. */
async function readSol(address) {
  const [{ value }, stays] = await Promise.all([
    ask(SOLANA, "getBalance", [address, { commitment: "confirmed" }]),
    ask(SOLANA, "getMinimumBalanceForRentExemption", [0]),
  ]);
  return { amount: BigInt(value), stays: BigInt(stays) };
}

/**
 * The tokens of `address`. Many public servers refuse to list them. Then only
 * the ones in `known` are looked up, and `all` is false.
 */
async function readSolanaTokens(address, known) {
  let [found, all] = [[], true];
  try {
    for (const programId of TOKENS) {
      const { value } = await ask(SOLANA, "getTokenAccountsByOwner", [
        address,
        { programId },
        { encoding: "jsonParsed", commitment: "confirmed" },
      ]);
      found.push(...value.map(({ pubkey, account }) => [pubkey, account]));
    }
  } catch (error) {
    if (!error.refused) throw error;
    all = false;
    const places = await Promise.all(
      known.flatMap((mint) =>
        TOKENS.map((program) => tokenAccount(address, mint, program)),
      ),
    );
    const read = await accounts(places, "jsonParsed");
    found = places.map((place, at) => [place, read[at]]);
  }
  const tokens = found.flatMap(([place, account]) => {
    const info = account?.data?.parsed?.info;
    if (info?.owner !== address || !info.tokenAmount) return [];
    const { amount, decimals } = info.tokenAmount;
    const program = account.owner;
    // The wallet will call it, so a server can't name one of its own.
    if (!TOKENS.includes(program)) return [];
    return [
      { place, program, token: info.mint, amount: BigInt(amount), decimals },
    ];
  });
  return { tokens, all };
}

/** How much of one holding `address` has now. */
async function readHeld(address, { token, place }) {
  if (!token) return (await readSol(address)).amount;
  const [account] = await accounts([place], "jsonParsed");
  const { amount } = account?.data?.parsed?.info?.tokenAmount ?? {};
  if (!amount) throw new Problem("Solana gave no balance.");
  return BigInt(amount);
}

// ------------------------------------------------------------ what gets signed

const signer = (address) => ({ address, signs: true, writes: true });
const writes = (address) => ({ address, writes: true });
const reads = (address) => ({ address });

/** What the owner lets the wallet do: Swig's `SignV2` around `inner`. */
function asWallet(wallet, owner, inner) {
  const named = [
    writes(wallet.account),
    writes(wallet.address),
    { address: owner, signs: true },
  ];
  const place = (account) => {
    const at = named.findIndex(({ address }) => address === account.address);
    if (at < 0) return named.push({ ...account, signs: false }) - 1;
    named[at].writes ||= account.writes;
    return at;
  };
  const calls = join(
    [inner.length],
    ...inner.map(({ program, accounts: names, data }) => [
      place(reads(program)),
      names.length,
      ...names.map(place),
      ...little(data.length, 2),
      ...data,
    ]),
  );
  return {
    program: SWIG,
    accounts: named,
    data: join(
      [11, 0],
      little(calls.length, 2),
      little(wallet.role, 4),
      calls,
      [2],
    ),
  };
}

/** Pays `amount` of one holding to `to`. Makes their token account first. */
async function solanaPayment(wallet, owner, { held, to, amount }) {
  const from = wallet.address;
  const pays = (program, names, data) =>
    asWallet(wallet, owner, [{ program, accounts: names, data }]);
  if (!held.token) {
    const data = join([2, 0, 0, 0], little(amount, 8));
    return [pays(SYSTEM, [signer(from), writes(to)], data)];
  }
  if (!TOKENS.includes(held.program)) {
    throw new Problem("That is no token program.");
  }
  const place = await tokenAccount(to, held.token, held.program);
  return [
    {
      // Does nothing when it is there already.
      program: TOKEN_ACCOUNTS,
      accounts: [
        signer(owner),
        writes(place),
        ...[to, held.token, SYSTEM, held.program].map(reads),
      ],
      data: [1],
    },
    pays(
      held.program,
      [writes(held.place), reads(held.token), writes(place), signer(from)],
      join([12], little(amount, 8), [held.decimals]),
    ),
  ];
}

/** Every role that isn't the owner's goes. */
const solanaEnding = (wallet, owner) =>
  wallet.roles.map(({ id }) => ({
    program: SWIG,
    accounts: [
      writes(wallet.account),
      signer(owner),
      reads(SYSTEM),
      signer(owner),
    ],
    // RemoveAuthorityV1: one byte says which account above signs, the last.
    data: join(
      [2, 0, 1, 0, 0, 0, 0, 0],
      little(wallet.role, 4),
      little(id, 4),
      [3],
    ),
  }));

/** One transaction with an empty place for the signature of `owner`. */
function transaction(owner, instructions, blockhash) {
  const named = [signer(owner)];
  for (const { program, accounts: names } of instructions) {
    for (const one of [...names, reads(program)]) {
      const known = named.find(({ address }) => address === one.address);
      if (known) known.writes ||= one.writes;
      else named.push({ ...one });
    }
  }
  if (named.some(({ signs }, at) => signs && at > 0)) {
    throw new Problem("Only the owner may sign.");
  }
  const order = [
    ...named.filter(({ writes: changes }) => changes),
    ...named.filter(({ writes: changes }) => !changes),
  ].map(({ address }) => address);
  const readOnly = named.filter(({ writes: changes }) => !changes).length;
  const message = join(
    [1, 0, readOnly],
    [order.length],
    ...order.map(fromBase58),
    fromBase58(blockhash),
    [instructions.length],
    ...instructions.map(({ program, accounts: names, data }) => [
      order.indexOf(program),
      names.length,
      ...names.map(({ address }) => order.indexOf(address)),
      // Two bytes of length from 128 on.
      ...(data.length < 128
        ? [data.length]
        : [(data.length & 127) | 128, data.length >> 7]),
      ...data,
    ]),
  );
  return join([1], new Uint8Array(64), message);
}

/**
 * The owner signs one transaction and it is sent with their own SOL. The
 * network runs it once before, so what it refuses is never signed.
 */
async function sendSolana(owner, instructions) {
  const { value: sol } = await ask(SOLANA, "getBalance", [owner.address]);
  if (!sol) throw new Problem(`${owner.name} needs some SOL for the fee.`);
  const { value: latest } = await ask(SOLANA, "getLatestBlockhash", [
    { commitment: "confirmed" },
  ]);
  const tip = join([3], little(100_000, 8));
  const limit = join([2], little(300_000, 4));
  const unsigned = transaction(
    owner.address,
    [
      { program: BUDGET, accounts: [], data: limit },
      { program: BUDGET, accounts: [], data: tip },
      ...instructions,
    ],
    latest.blockhash,
  );
  const { value: trial } = await ask(SOLANA, "simulateTransaction", [
    toBase64(unsigned),
    { encoding: "base64", commitment: "confirmed" },
  ]);
  if (trial.err) {
    const said = trial.logs?.findLast((line) => /error|failed/i.test(line));
    throw new Problem(
      `Solana would refuse this: ${said ?? JSON.stringify(trial.err)}`,
    );
  }
  const signed = await owner.sign(unsigned);
  const signature = await ask(SOLANA, "sendTransaction", [
    toBase64(signed),
    { encoding: "base64", preflightCommitment: "confirmed" },
  ]);
  for (let tries = 0; tries < 60; tries++) {
    const { value } = await ask(SOLANA, "getSignatureStatuses", [[signature]]);
    if (value[0]?.err) throw new Problem("Solana refused it. Nothing moved.");
    if (value[0] && value[0].confirmationStatus !== "processed") return;
    await pause(1500);
  }
  throw new Problem(
    "Not in a block on Solana yet. Close this and read again later.",
  );
}
