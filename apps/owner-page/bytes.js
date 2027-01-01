// Numbers, addresses and bytes. Nothing in this file knows a wallet.

const fromHex = (hex) =>
  Uint8Array.from(hex.replace(/^0x/, "").match(/../g) ?? [], (pair) =>
    parseInt(pair, 16),
  );
const toHex = (bytes) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const join = (...parts) => Uint8Array.from(parts.flatMap((part) => [...part]));
const same = (a, b) =>
  a.length === b.length && a.every((byte, at) => byte === b[at]);

/** `value` in `size` bytes, smallest first, as Solana writes numbers. */
const little = (value, size) =>
  Uint8Array.from({ length: size }, (_, at) =>
    Number((BigInt(value) >> BigInt(8 * at)) & 255n),
  );
const fromLittle = (bytes) =>
  [...bytes].reduceRight((sum, byte) => sum * 256n + BigInt(byte), 0n);

// ------------------------------------------------------------------- amounts

/** 4915000000n with 6 decimals is "4,915". */
function showAmount(units, decimals) {
  const text = units.toString().padStart(decimals + 1, "0");
  const whole = text.slice(0, text.length - decimals);
  const rest = text.slice(text.length - decimals).replace(/0+$/, "");
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ",");
  return rest ? `${grouped}.${rest}` : grouped;
}

/** The way back. `null` for anything that is no exact amount above zero. */
function readAmount(text, decimals) {
  const plain = text.trim().replace(/,(?=\d{3}(\D|$))/g, "");
  const [, whole, rest = ""] = /^(\d+)(?:\.(\d+))?$/.exec(plain) ?? [];
  if (!whole || rest.length > decimals) return null;
  return BigInt(whole + rest.padEnd(decimals, "0")) || null;
}

// --------------------------------------------------------------- EVM address

/** Keccak-256 of bytes, as hex. */
function keccak(bytes) {
  const MASK = (1n << 64n) - 1n;
  const turn = (x, by) => ((x << by) | (x >> (64n - by))) & MASK;
  const lanes = Array(25).fill(0n);
  const size = Math.ceil((bytes.length + 1) / 136) * 136;
  const padded = new Uint8Array(size);
  padded.set(bytes);
  padded[bytes.length] ^= 1;
  padded[size - 1] ^= 128;
  for (let block = 0; block < size; block += 136) {
    for (let lane = 0; lane < 17; lane++) {
      const at = block + 8 * lane;
      lanes[lane] ^= fromLittle(padded.subarray(at, at + 8));
    }
    let shift = 1;
    for (let round = 0; round < 24; round++) {
      const sums = [0, 1, 2, 3, 4].map(
        (x) =>
          lanes[x] ^
          lanes[x + 5] ^
          lanes[x + 10] ^
          lanes[x + 15] ^
          lanes[x + 20],
      );
      for (let at = 0; at < 25; at++) {
        lanes[at] ^= sums[(at + 4) % 5] ^ turn(sums[(at + 1) % 5], 1n);
      }
      let [x, y, moved] = [1, 0, lanes[1]];
      for (let step = 0; step < 24; step++) {
        [x, y] = [y, (2 * x + 3 * y) % 5];
        const by = BigInt((((step + 1) * (step + 2)) / 2) % 64);
        [moved, lanes[x + 5 * y]] = [lanes[x + 5 * y], turn(moved, by)];
      }
      for (let row = 0; row < 25; row += 5) {
        const old = lanes.slice(row, row + 5);
        for (let at = 0; at < 5; at++) {
          lanes[row + at] =
            old[at] ^ (~old[(at + 1) % 5] & MASK & old[(at + 2) % 5]);
        }
      }
      for (let bit = 0; bit < 7; bit++) {
        if (shift & 1) lanes[0] ^= 1n << BigInt(2 ** bit - 1);
        shift = (shift << 1) ^ (shift >> 7 ? 0x171 : 0);
      }
    }
  }
  return toHex(join(...lanes.slice(0, 4).map((lane) => little(lane, 8))));
}

/**
 * An EVM address the way it is shown: some letters are capital, and say
 * whether one is wrong (EIP-55). `null` when it is none, or when they do.
 */
function evmAddress(text) {
  const typed = text.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(typed)) return null;
  const plain = typed.slice(2).toLowerCase();
  const sums = keccak(new TextEncoder().encode(plain));
  const shown = `0x${[...plain]
    .map((letter, at) => (sums[at] >= "8" ? letter.toUpperCase() : letter))
    .join("")}`;
  const mixed = /[a-f]/.test(typed.slice(2)) && /[A-F]/.test(typed);
  return mixed && typed !== shown ? null : shown;
}

// ------------------------------------------------------------ Solana address

const LETTERS = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function toBase58(bytes) {
  let number = BigInt(`0x${toHex(bytes) || "0"}`);
  let text = "";
  for (; number > 0n; number /= 58n) text = LETTERS[number % 58n] + text;
  const zeros = bytes.findIndex((byte) => byte !== 0);
  return "1".repeat(zeros < 0 ? bytes.length : zeros) + text;
}

/** The 32 bytes of a Solana address, or `null`. */
function fromBase58(text) {
  const typed = text.trim();
  if (!typed || [...typed].some((letter) => !LETTERS.includes(letter))) {
    return null;
  }
  const number = [...typed].reduce(
    (sum, letter) => sum * 58n + BigInt(LETTERS.indexOf(letter)),
    0n,
  );
  const hex = number.toString(16);
  if (hex.length > 64) return null;
  const bytes = fromHex(hex.padStart(64, "0"));
  return toBase58(bytes) === typed ? bytes : null;
}

// ---------------------------------------------------------- asking the server

/** What went wrong, in words the page can show. */
class Problem extends Error {}

/** At most four questions at once for each server: more, and some refuse. */
const lanes = new Map();
function inTurn(server, work) {
  const mine = lanes.get(server) ?? Array(4).fill(Promise.resolve());
  const turn = mine.shift().then(work);
  mine.push(turn.catch(() => undefined));
  lanes.set(server, mine);
  return turn;
}

/**
 * One question to one server. Throws when there is no answer, so nothing that
 * was not read can look like zero. `error.refused` is what the server said.
 */
const ask = (chain, method, params = []) =>
  inTurn(serverOf(chain), async () => {
    for (let attempt = 1; attempt <= 4; attempt++) {
      const answer = await fetch(serverOf(chain), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(10_000),
      })
        .then((response) => (response.status === 429 ? null : response.json()))
        .catch(() => null);
      const refused = answer?.error && String(answer.error.message);
      if (!answer || /rate limit|too many req|request limit/i.test(refused)) {
        await pause(500 * attempt);
        continue;
      }
      if (refused || answer.result === undefined) {
        const problem = new Problem(
          `${chain.name}’s server refused to answer.`,
        );
        problem.refused = refused || "no result";
        throw problem;
      }
      return answer.result;
    }
    throw new Problem(`${chain.name} doesn’t answer.`);
  });

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
