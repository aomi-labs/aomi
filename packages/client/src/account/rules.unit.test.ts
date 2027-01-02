import { describe, expect, it, vi } from "vitest";
import {
  addAmounts,
  sameRuleAddress,
  AccountRulesTransport,
  limitPlace,
  limitUse,
  netChanges,
  parseRuleCatalog,
  parseRuleChange,
  parseRules,
  rulesDraft,
  type AomiRuleAccess,
} from "./rules";

const none = { on_chain: [], waiting: [] };
const access = (value: AomiRuleAccess) => ({
  value,
  text: value === "run" ? "Runs without asking" : "Asks you first",
  ...none,
  you_sign: [],
});
const TO = "0x4E270000000000000000000000000000000000001";

const RULES = {
  wallet: { id: "aw_1", name: "Trading", standing: "active" },
  revision: 3,
  rules: {
    everywhere: [
      {
        id: "e1",
        action: "spend",
        token: "usdc",
        amount: "200",
        per: "week",
        since: 5,
      },
    ],
    apps: [
      {
        who: "aave",
        chains: ["eip155:8453"],
        access: "run",
        limits: [
          {
            id: "a1",
            action: "spend",
            token: "usdc",
            amount: "100",
            per: "week",
            position: "usdc-base",
            since: 6,
          },
        ],
      },
    ],
    addresses: [
      {
        who: TO,
        name: "Rent",
        chains: ["eip155:8453"],
        access: "ask",
        limits: [
          {
            id: "s1",
            action: "send",
            token: "usdc",
            amount: "50",
            per: "transaction",
            since: 7,
          },
        ],
      },
    ],
    other_apps: "run",
  },
  coverage: {
    everywhere: [
      {
        id: "e1",
        text: "Spend 200 USDC a week",
        used: "85",
        left: "115",
        ...none,
      },
    ],
    apps: [
      {
        app: "aave",
        name: "Aave",
        chains: ["eip155:8453"],
        access: access("run"),
        limits: [
          {
            id: "a1",
            text: "Spend 100 USDC a week in USDC on Base",
            used: "120",
            left: "0",
            ...none,
          },
        ],
      },
    ],
    addresses: [
      {
        address: TO,
        name: "Rent",
        chains: ["eip155:8453"],
        access: access("ask"),
        limits: [{ id: "s1", text: "Send 50 USDC per transaction", ...none }],
      },
    ],
    other_apps: access("run"),
    unread: [],
  },
  waiting: null,
  read_at: {},
};

const CHANGE = {
  id: "ch_1",
  wallet: { id: "aw_1", name: "Trading" },
  state: "waiting",
  by: { kind: "agent", name: "Claude" },
  base: 3,
  made_at: 10,
  expires_at: 20,
  decided_at: null,
  lines: [
    {
      text: "Aave limit on Base: 100 to 150 USDC a week",
      looser: true,
      title: "Aave limit",
      place: "Base",
      from: "100",
      to: "150 USDC a week",
      mark: { app: "aave" },
    },
  ],
  sign: [],
};

it("adds amounts without losing a digit", () => {
  expect(addAmounts("0.123456789012345678", "0.000000000000000002")).toBe(
    "0.12345678901234568",
  );
  expect(addAmounts("9007199254740993", "0.000000000000000001")).toBe(
    "9007199254740993.000000000000000001",
  );
  expect(addAmounts("60", "80")).toBe("140");
  expect(addAmounts("0.5", "0.5")).toBe("1");
  expect(addAmounts("0", "0.01")).toBe("0.01");
});

it("knows an EVM address in any case, a Solana one only exactly", () => {
  const checksummed = "0x4E27aBcD00000000000000000000000000000001";
  expect(sameRuleAddress(checksummed, checksummed.toLowerCase())).toBe(true);
  const solana = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  expect(sameRuleAddress(solana, solana)).toBe(true);
  expect(sameRuleAddress(solana, solana.toLowerCase())).toBe(false);
});

describe("reading rules", () => {
  it("keeps what the server sent", () => {
    expect(parseRules({ ...RULES, waiting: CHANGE })).toEqual({
      ...RULES,
      waiting: CHANGE,
    });
  });

  it("fails on a change line without its parts", () => {
    const [line] = CHANGE.lines;
    for (const part of ["title", "place", "to", "mark"])
      expect(() =>
        parseRuleChange({ ...CHANGE, lines: [{ ...line, [part]: undefined }] }),
      ).toThrow(`line.${part}`);
  });

  it("knows a change of protection itself", () => {
    const read = (protection: unknown) =>
      parseRuleChange({
        ...CHANGE,
        lines: [{ ...CHANGE.lines[0], mark: { protection } }],
      }).lines[0]?.mark;
    expect(read(true)).toEqual({ protection: true });
    for (const other of [false, null, "true", undefined])
      expect(read(other)).toEqual({});
  });

  it("says how the caller's own connection asks", () => {
    expect(parseRules({ ...RULES, ask_mode: "instant" }).ask_mode).toBe(
      "instant",
    );
    expect(parseRules(RULES)).not.toHaveProperty("ask_mode");
  });

  it("reads what each chain counted, and leaves a chain nobody read out", () => {
    const chained = structuredClone(RULES);
    const use = {
      chain: "eip155:8453",
      used: "50",
      left: "150",
      read_at: 1_700_000_000,
    };
    Object.assign(chained.coverage.everywhere[0]!, { per_chain: [use] });
    expect(parseRules(chained).coverage.everywhere[0]!.per_chain).toEqual([
      use,
    ]);
    expect(parseRules(RULES).coverage.everywhere[0]).not.toHaveProperty(
      "per_chain",
    );
    Object.assign(chained.coverage.everywhere[0]!, {
      per_chain: [{ chain: "eip155:8453" }],
    });
    expect(() => parseRules(chained)).toThrow("limit.per_chain.used");
  });

  it("keeps a word it does not know, and its text", () => {
    const newer = structuredClone(RULES);
    newer.rules.apps[0]!.access = "sometimes";
    newer.coverage.apps[0]!.access = {
      ...access("run"),
      value: "sometimes" as AomiRuleAccess,
      text: "Runs on weekdays",
    };
    const rules = parseRules(newer);
    expect(rules.coverage.apps[0]!.access.text).toBe("Runs on weekdays");
    expect(rulesDraft(rules).rules.apps[0]!.access).toBe("sometimes");
    expect(parseRuleChange({ ...CHANGE, state: "undone" }).state).toBe(
      "undone",
    );
  });

  it("fails instead of showing fewer rules than there are", () => {
    const short = structuredClone(RULES);
    short.coverage.apps = [];
    expect(() => parseRules(short)).toThrow("coverage must have the rows");
    expect(() => parseRules({})).toThrow("Invalid rules response");
    expect(() => parseRules({ ...RULES, rules: undefined })).toThrow();
  });

  it("offers no action it has no words for", () => {
    const app = {
      id: "aave",
      name: "Aave",
      icon: null,
      chains: [],
      actions: ["spend", "lend"],
      markets: [],
      protectable: [],
    };
    expect(
      parseRuleCatalog({ apps: [app], tokens: [], chains: [] }).apps[0]!
        .actions,
    ).toEqual(["spend"]);
  });
});

describe("a draft", () => {
  const rules = parseRules(RULES);

  it("is the full rules without what only the server sets", () => {
    const draft = rulesDraft(rules);
    expect(draft.revision).toBe(3);
    expect(JSON.stringify(draft)).not.toContain("since");
    expect(draft.rules.apps[0]!.limits[0]).toEqual({
      id: "a1",
      action: "spend",
      token: "usdc",
      amount: "100",
      per: "week",
      position: "usdc-base",
    });
    // Editing it leaves the rules that were read alone.
    draft.rules.apps[0]!.limits[0]!.amount = "1";
    draft.rules.everywhere.pop();
    expect(rules.rules.apps[0]!.limits[0]!.amount).toBe("100");
    expect(rules.rules.everywhere).toHaveLength(1);
  });

  it("finds where a limit stands", () => {
    expect(
      ["e1", "a1", "s1", "gone"].map((id) => limitPlace(rules.rules, id)),
    ).toEqual([
      { kind: "everywhere" },
      { kind: "app", who: "aave" },
      { kind: "address", who: TO },
      null,
    ]);
  });

  it("measures how full a limit is", () => {
    expect(limitUse({ amount: "200" }, { used: "85" })).toBe(0.425);
    expect(limitUse({ amount: "100" }, { used: "120" })).toBe(1);
    expect(limitUse({ amount: "50" }, {})).toBeNull();
  });
});

describe("what is left of a trade with a loan", () => {
  const change = (asset: string, direction: "in" | "out", amount: string) => ({
    asset,
    direction,
    amount,
  });

  it("is one amount per asset, without what went out and came back", () => {
    expect(
      netChanges([
        change("usdc", "in", "50"),
        change("usdc", "out", "100"),
        change("weth", "in", "7"),
        change("aweth", "in", "7"),
        change("weth", "out", "7"),
      ]),
    ).toEqual([change("usdc", "out", "50"), change("aweth", "in", "7")]);
  });

  it("keeps one token on two chains apart", () => {
    const on = (chainId: number, direction: "in" | "out") => ({
      ...change("native", direction, "1"),
      chainId,
    });
    expect(netChanges([on(1, "in"), on(8453, "out")])).toHaveLength(2);
  });

  it("is nothing it can say when an amount can't be read", () => {
    expect(
      netChanges([change("usdc", "in", "1"), change("usdc", "out", "0.5")]),
    ).toBeUndefined();
  });
});

describe("the requests", () => {
  const transport = (answer: unknown) => {
    const send = vi.fn(async (..._args: unknown[]) => Response.json(answer));
    return { send, rules: new AccountRulesTransport(send as never) };
  };
  const draft = rulesDraft(parseRules(RULES));

  it("asks for a change, or only to sign at once", async () => {
    const { send, rules } = transport({
      status: "waiting",
      rules: { ...RULES, waiting: CHANGE },
      sign: [],
    });
    const result = await rules.propose("aw 1", draft);
    expect(result.rules.waiting?.id).toBe("ch_1");
    expect(send.mock.lastCall).toMatchObject([
      "POST",
      "/v1/account/wallets/aw%201/rules/propose",
      { body: draft },
    ]);
    await rules.propose("aw 1", { instant_here: true });
    expect(send.mock.lastCall?.[2]).toMatchObject({
      body: { instant_here: true },
    });
  });

  it("previews, answers and pages", async () => {
    const preview = {
      direction: "looser",
      lines: CHANGE.lines,
      notes: ["Aave now runs without asking."],
      sign: [],
    };
    const one = transport(preview);
    await expect(one.rules.preview("aw_1", draft)).resolves.toEqual(preview);

    const two = transport({ status: "applied", rules: RULES, sign: [] });
    await two.rules.answerChange("ch_1", "approve");
    expect(two.send.mock.lastCall).toMatchObject([
      "POST",
      "/v1/account/rule-changes/ch_1",
      { body: { answer: "approve" } },
    ]);

    const three = transport({ changes: [CHANGE], next: "ch_1" });
    await expect(
      three.rules.changes("aw_1", { before: "ch_9" }),
    ).resolves.toEqual({ changes: [CHANGE], next: "ch_1" });
    expect(three.send.mock.lastCall).toMatchObject([
      "GET",
      "/v1/account/wallets/aw_1/rules/changes",
      { query: { before: "ch_9" } },
    ]);
  });
});
