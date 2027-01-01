// @vitest-environment node
// The page's own way to write Solana's bytes, against Solana's library.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { toHex } from "viem";
import { expect, it } from "vitest";

const { PublicKey, SystemProgram, Transaction } = createRequire(
  resolve("packages/client/package.json"),
)("@solana/web3.js");
const SVM = "So11111111111111111111111111111111111111112";
const code = ["bytes.js", "solana.js"]
  .map((name) => readFileSync(resolve("apps/owner-page", name), "utf8"))
  .join("\n");
const page = new Function(
  `${code}\nreturn { fromBase58, transaction, isKey, tokenAccount, solanaPayment };`,
)();

it("writes a Solana transaction as Solana's own library does", async () => {
  const [from, to] = [new PublicKey(SVM), PublicKey.default];
  const transfer = SystemProgram.transfer({
    fromPubkey: from,
    toPubkey: from,
    lamports: 7,
  });
  const theirs = new Transaction({ feePayer: from, recentBlockhash: SVM }).add(
    transfer,
  );
  const ours = page.transaction(
    SVM,
    [
      {
        program: to.toBase58(),
        accounts: transfer.keys.map(({ pubkey, isSigner, isWritable }) => ({
          address: pubkey.toBase58(),
          signs: isSigner,
          writes: isWritable,
        })),
        data: transfer.data,
      },
    ],
    SVM,
  );
  expect(toHex(ours.slice(65))).toBe(toHex(theirs.serializeMessage()));
  for (let seed = 0; seed < 40; seed++) {
    const bytes = page.fromBase58(SVM).map((byte, at) => byte ^ (seed + at));
    expect(page.isKey(bytes)).toBe(PublicKey.isOnCurve(bytes));
    const owner = new PublicKey(bytes);
    const program = new PublicKey(
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    );
    const [place] = PublicKey.findProgramAddressSync(
      [owner, program, from].map((key) => key.toBuffer()),
      new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
    );
    expect(
      await page.tokenAccount(owner.toBase58(), SVM, program.toBase58()),
    ).toBe(place.toBase58());
  }
});

it("pays tokens through Solana's two token programs only", async () => {
  const wallet = { account: SVM, address: SVM, role: 1 };
  const pay = (program) =>
    page.solanaPayment(wallet, SVM, {
      held: { token: SVM, place: SVM, decimals: 6, program },
      to: SVM,
      amount: 1n,
    });
  for (const program of [
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  ]) {
    expect(await pay(program)).toHaveLength(2);
  }
  for (const program of [
    "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
    undefined,
  ]) {
    await expect(pay(program)).rejects.toThrow("no token program");
  }
});
