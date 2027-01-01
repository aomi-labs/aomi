// @vitest-environment jsdom
//
// What the page says and refuses, without a chain. Its bytes and everything it
// signs run on local copies of Base and Solana in tests/owner-page.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  hashTypedData,
  keccak256,
  parseAbi,
  toHex,
} from "viem";
import { beforeEach, expect, it, vi } from "vitest";

const FILES = ["chains.js", "bytes.js", "evm.js", "solana.js", "page.js"];
const file = (name) => readFileSync(resolve("apps/owner-page", name), "utf8");
const EVM = "0x7a3F0000000000000000000000000000000091c2".toLowerCase();
const SVM = "So11111111111111111111111111111111111111112";
const PICTURE = "data:image/png;base64,AA==";

const announce = (name, provider, icon = PICTURE) =>
  window.dispatchEvent(
    new CustomEvent("eip6963:announceProvider", {
      detail: { info: { uuid: name, name, icon }, provider },
    }),
  );
const solana = (name, connect) =>
  window.dispatchEvent(
    new CustomEvent("wallet-standard:register-wallet", {
      detail: ({ register }) =>
        register({
          name,
          icon: PICTURE,
          chains: ["solana:mainnet"],
          features: {
            "standard:connect": { connect },
            "solana:signTransaction": { signTransaction: vi.fn() },
          },
        }),
    }),
  );
const row = (name) => document.querySelector(`[data-wallet="${name}"]`);

/** What the files define, by name. */
let page;
beforeEach(() => {
  document.documentElement.innerHTML = file("index.html").replace(
    /<script[^>]*><\/script>/g,
    "",
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Promise.reject(new Error("no network here"))),
  );
  const names =
    "EVM_CHAINS, SOLANA, serverAddress, keccak, evmAddress, fromBase58, toBase58, showAmount, readAmount, typedData, values, list, struct, blob, word, CALL";
  page = new Function(`${FILES.map(file).join("\n")}\nreturn { ${names} };`)();
});

it("loads nothing from anywhere, and asks only the networks' servers", () => {
  const html = file("index.html");
  expect(html).toContain("default-src 'none'; script-src 'self'");
  expect(
    [...html.matchAll(/(?:src|href)="([^"]*)"/g)].map((x) => x[1]),
  ).toEqual(["./page.css", ...FILES.map((name) => `./${name}`)]);
  const all = ["page.css", ...FILES].map((name) => [name, file(name)]);
  for (const [name, text] of all) {
    expect(text).not.toMatch(
      /@import|url\(|XMLHttp|WebSocket|innerHTML|eval\(/,
    );
    if (name !== "chains.js") expect(text).not.toMatch(/https?:\/\/[a-z0-9]/);
  }
  // The rule that is added first names the servers in use and no other.
  const rule = [...document.querySelectorAll("meta[http-equiv]")].at(-1);
  expect(rule.content.split(" ")).toEqual([
    "connect-src",
    ...[...page.EVM_CHAINS, page.SOLANA].map(
      ({ server }) => new URL(server).origin,
    ),
  ]);
});

it("takes https servers and the ones on this computer", () => {
  for (const good of ["https://a.example/key", "http://127.0.0.1:8545/"]) {
    expect(page.serverAddress(good)).toBe(good);
  }
  for (const bad of ["http://a.example", "javascript:1", "a.example", ""]) {
    expect(page.serverAddress(bad)).toBeNull();
  }
});

it("asks each wallet for its address and for nothing else", async () => {
  expect(document.body.textContent).toContain("No wallet in this browser.");
  const request = vi.fn(async () => [EVM]);
  announce("Rabby", { request });
  solana("Phantom", async () => ({
    accounts: [{ address: SVM, chains: ["solana:mainnet"] }],
  }));
  row("Rabby").querySelector("button").click();
  row("Phantom").querySelector("button").click();
  await vi.waitFor(() => {
    expect(row("Rabby").textContent).toMatch(/^Rabby0x7A3f…91c2$/i);
    expect(row("Phantom").textContent).toBe("PhantomSo1111…1112");
  });
  expect(request.mock.calls).toEqual([[{ method: "eth_requestAccounts" }]]);
  expect(document.getElementById("end-access").disabled).toBe(true);
});

it("says so when a wallet refuses, and it can be asked again", async () => {
  announce("Rabby", { request: async () => Promise.reject(new Error("no")) });
  row("Rabby").querySelector("button").click();
  await vi.waitFor(() =>
    expect(document.getElementById("said").textContent).toBe(
      "Rabby did not connect.",
    ),
  );
  expect(row("Rabby").querySelector("button").disabled).toBe(false);
});

it("shows no picture that would have to be fetched", () => {
  announce("Tracker", { request: vi.fn() }, "https://example.com/a.png");
  expect(row("Tracker").querySelector("img")).toBeNull();
});

it("reads and shows amounts exactly", () => {
  for (const [units, decimals, text] of [
    [4_915_000_000n, 6, "4,915"],
    [5n, 6, "0.000005"],
    [1_234_567_890n, 0, "1,234,567,890"],
    [0n, 18, "0"],
  ]) {
    expect(page.showAmount(units, decimals)).toBe(text);
    expect(page.readAmount(text, decimals)).toBe(units || null);
  }
  for (const wrong of ["", "-1", "1e3", "1,5", "1.2345678", ".5", "0x1"]) {
    expect(page.readAmount(wrong, 6)).toBeNull();
  }
});

it("writes addresses and hashes as everyone does", () => {
  for (const size of [0, 1, 135, 136, 137, 300]) {
    const bytes = Uint8Array.from({ length: size }, (_, at) => (at * 7) % 256);
    expect(`0x${page.keccak(bytes)}`).toBe(keccak256(bytes));
  }
  const right = getAddress(EVM);
  expect(page.evmAddress(EVM)).toBe(right);
  expect(page.evmAddress(right)).toBe(right);
  expect(page.evmAddress(right.replace("A", "a"))).toBeNull();
  expect(page.toBase58(page.fromBase58(SVM))).toBe(SVM);
  for (const wrong of ["", SVM.slice(1), `${SVM}1`, "0OIl", EVM]) {
    expect(page.fromBase58(wrong)).toBeNull();
  }
});

it("writes what contracts read, and what the owner's wallet hashes", () => {
  const abi = parseAbi([
    "struct Execution { address target; uint256 value; bytes callData; }",
    "function execute(bytes32 mode, bytes executionCalldata)",
  ]);
  const calls = [
    { target: EVM, value: 5n, callData: "0x" },
    { target: EVM, value: 0n, callData: `0x${"ab".repeat(33)}` },
  ];
  const { values, list, struct, blob, word, CALL } = page;
  const inner = values(
    list(
      calls.map(({ target, value, callData }) =>
        struct(word(target), word(value), blob(callData)),
      ),
    ),
  );
  expect(`0x${inner}`).toBe(
    encodeAbiParameters(
      [
        {
          ...abi[0],
          type: "tuple[]",
          components: [
            { name: "target", type: "address" },
            { name: "value", type: "uint256" },
            { name: "callData", type: "bytes" },
          ],
        },
      ],
      [calls],
    ),
  );
  expect(CALL.execute + values(word(1), blob(inner))).toBe(
    encodeFunctionData({ abi, args: [toHex(1n, { size: 32 }), `0x${inner}`] }),
  );
  const op = {
    sender: getAddress(EVM),
    nonce: "0",
    initCode: "0x",
    callData: "0x12",
    accountGasLimits: toHex(1n, { size: 32 }),
    preVerificationGas: "0",
    gasFees: toHex(0n, { size: 32 }),
    paymasterAndData: "0x",
  };
  const typed = page.typedData({ id: 8453 }, op);
  const { EIP712Domain: _, ...types } = typed.types;
  expect(typed.domain.verifyingContract).toBe(op.sender);
  expect(hashTypedData({ ...typed, types })).toMatch(/^0x[0-9a-f]{64}$/);
});
