import { describe, expect, it, vi } from "vitest";
import { AccountProtectionTransport, parseProtection } from "./protection";

const OWNER = "0x7a3F000000000000000000000000000000091c2";
const TYPED = {
  domain: { chainId: 8453, salt: "0x00" },
  types: { Delegation: [{ name: "delegate", type: "address" }] },
  primaryType: "Delegation",
  message: { delegate: OWNER, extra: [1, "2", null] },
};
const NEXT = {
  step: "s1",
  signer: OWNER,
  chain: "eip155:8453",
  valid_until: 1_800_000_000,
  payload: { kind: "evm_typed_data", typed_data: TYPED },
};
const PLAN = {
  id: "p1",
  kind: "on",
  revision: 3,
  lines: [
    {
      group: "everywhere",
      text: "200 USDC a week",
      mark: { token: "token:usdc" },
      chains: ["eip155:8453"],
      on_chain: true,
    },
  ],
  notes: [],
  steps: [
    {
      id: "s1",
      chain: "eip155:8453",
      part: "spending",
      title: "Spending",
      text: "At most 200 USDC a week",
      lines: [
        {
          title: "USDC",
          text: "At most, a week · Base",
          value: "200",
          was: null,
          mark: { token: "token:usdc" },
        },
      ],
      state: "todo",
      signer: OWNER,
      error: null,
    },
  ],
  next: NEXT,
  done: false,
  text: "Nothing changed",
};
const PROTECTION = {
  wallet: { id: "aw_1", name: "Trading", standing: "active" },
  revision: 3,
  text: "Sign on Base to finish protection",
  owners: { evm: { address: OWNER, name: "Rabby" }, solana: null },
  chains: [
    {
      chain: "eip155:8453",
      state: "waiting",
      text: "Sign Base",
      offered: true,
      why_not: null,
      read_at: 1_790_000_000,
      parts: [{ part: "spending", state: "asked", text: "Sign Base" }],
    },
  ],
  open: PLAN,
  recovery: {
    wallets: [
      // Once for each app wallet it ever had.
      { address: OWNER, app_wallet: `0x${"b".repeat(40)}` },
      { address: OWNER, app_wallet: `0x${"c".repeat(40)}` },
      { address: OWNER },
      { swig: "9B5XszUGdMaxCZ7uSQhPzdks5ZQSmWxrmzCSvtJ6Ns6g" },
    ],
    tokens: [
      { chain: 8453, address: `0x${"d".repeat(40)}` },
      {
        chain: "solana",
        address: "So11111111111111111111111111111111111111112",
      },
    ],
  },
};

describe("a wallet's protection", () => {
  it("keeps what the server sent", () => {
    expect(parseProtection(PROTECTION)).toEqual(PROTECTION);
  });

  it("keeps all of the recovery file, also what it does not know", () => {
    const recovery = {
      version: 2,
      wallets: [{ address: OWNER, chains: [8453] }],
      tokens: [{ chain: 8453, address: OWNER, symbol: "USDC" }],
    };
    expect(parseProtection({ ...PROTECTION, recovery }).recovery).toEqual(
      recovery,
    );
  });

  it("keeps a word it does not know, and its text", () => {
    const [chain] = PROTECTION.chains;
    const read = parseProtection({
      ...PROTECTION,
      open: null,
      chains: [
        {
          ...chain,
          state: "resting",
          text: "Resting",
          parts: [{ part: "votes", state: "parked", text: "Parked" }],
        },
      ],
    });
    expect(read.chains[0]).toMatchObject({
      state: "resting",
      text: "Resting",
      parts: [{ part: "votes", state: "parked", text: "Parked" }],
    });
  });

  it("fails instead of showing less than there is", () => {
    for (const broken of [
      { ...PROTECTION, chains: undefined },
      { ...PROTECTION, recovery: undefined },
      { ...PROTECTION, recovery: { wallets: [{}], tokens: [] } },
      { ...PROTECTION, open: { ...PLAN, steps: undefined } },
      { ...PROTECTION, owners: { evm: {}, solana: null } },
    ])
      expect(() => parseProtection(broken)).toThrow();
  });

  it("never offers to sign a payload it does not know", () => {
    const next = { ...NEXT, payload: { kind: "evm_hash", hash: "0x1" } };
    expect(() =>
      parseProtection({ ...PROTECTION, open: { ...PLAN, next } }),
    ).toThrow("unsupported payload: evm_hash");
  });
});

describe("the calls", () => {
  const calls = (answer: unknown) => {
    const send = vi.fn(async () => Response.json(answer));
    return {
      send,
      protection: new AccountProtectionTransport(send as never),
    };
  };
  const sent = (send: ReturnType<typeof vi.fn>) =>
    send.mock.calls.map(([method, path, options]) => [
      method,
      path,
      (options as { body?: unknown } | undefined)?.body,
    ]);

  it("reads, prepares and submits", async () => {
    const read = calls(PROTECTION);
    await read.protection.get("aw/1");
    expect(sent(read.send)).toEqual([
      ["GET", "/v1/account/wallets/aw%2F1/protection", undefined],
    ]);

    const plan = calls(PLAN);
    const action = {
      kind: "on",
      chains: ["eip155:8453"],
      owners: { evm: OWNER },
    } as const;
    const prepared = await plan.protection.prepare("aw_1", {
      revision: 3,
      action,
    });
    // Exactly the message that came: a wallet signs nothing else.
    expect(prepared.next?.payload).toEqual({
      kind: "evm_typed_data",
      typed_data: TYPED,
    });
    const answer = {
      plan: "p1",
      step: "s1",
      result: { kind: "rejected" },
    } as const;
    await plan.protection.submit("aw_1", answer);
    expect(sent(plan.send)).toEqual([
      [
        "POST",
        "/v1/account/wallets/aw_1/protection/prepare",
        { revision: 3, action },
      ],
      ["POST", "/v1/account/wallets/aw_1/protection/submit", answer],
    ]);
  });

  it("says that a Solana wallet takes v1, and nothing where it doesn't", async () => {
    const { protection, send } = calls(NEXT, NEXT);
    await protection.prepareCommit("c1", 4, { canSignV1Transaction: true });
    await protection.prepareCommit("c1", 4, { canSignV1Transaction: false });
    expect(sent(send).map(([, , body]) => body)).toEqual([
      { version: 4, can_sign_v1_transaction: true },
      { version: 4 },
    ]);
  });

  it("signs one trade as the owner", async () => {
    const first = calls(NEXT);
    expect(await first.protection.prepareCommit("c1", 4)).toEqual(NEXT);
    // A flash loan has a second signature.
    const result = { kind: "signature", signature: "0xsig" } as const;
    expect(await first.protection.submitCommit("c1", 4, result)).toEqual({
      next: NEXT,
    });
    expect(sent(first.send)).toEqual([
      ["POST", "/v1/account/commits/c1/owner-sign", { version: 4 }],
      [
        "POST",
        "/v1/account/commits/c1/owner-sign/submit",
        { version: 4, result },
      ],
    ]);

    const commit = { commit_id: "c1", state: "submitted", version: 5 };
    expect(
      await calls(commit).protection.submitCommit("c1", 4, result),
    ).toEqual({ commit });
    await expect(
      calls({ ok: true }).protection.submitCommit("c1", 4, result),
    ).rejects.toThrow("commit_id");
  });
});
