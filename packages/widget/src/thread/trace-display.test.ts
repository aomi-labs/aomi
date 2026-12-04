import { describe, expect, it } from "vitest";
import type { Display } from "@aomi-labs/client";

import {
  burstHeading,
  burstLine,
  burstResult,
  chipExact,
  chipIcon,
  chipMark,
  chipLabel,
  chipTitle,
  failedTally,
  foldMoved,
  groupMembers,
  groupRows,
  memberChips,
  stepView,
  sumChips,
} from "./trace-display";
import {
  address,
  allowance,
  amount,
  answer,
  ARBITRUM,
  balance,
  BASE,
  count,
  ETHEREUM,
  moved,
  problem,
  quiet,
  SOLANA,
  STAGED,
  status,
  step,
  token,
  wallet,
} from "@/test/trace-fixtures";

const steps = (displays: Display[], done = true) =>
  displays.map((display, index) => ({
    view: stepView(`tool_${index}`, display, done),
    groupable: true,
  }));
const line = (displays: Display[]) =>
  burstLine(groupRows(steps(displays)))?.text;
const result = (displays: Display[]) =>
  burstResult(groupRows(steps(displays)))?.chip.label;

const write = (noun: string, owner?: string, extra = {}) =>
  step("Prepared", noun, {
    owner,
    tier: 1,
    icon: "glyph:prepare",
    chips: [BASE, STAGED],
    ...extra,
  });
const withdrawal = (owner: string) => write("withdrawal", owner);
const check = (noun: string, owner?: string, tier = 3) =>
  step("Checked", noun, { owner, tier });
const group = (key: string, noun: string) => ({
  group: {
    key,
    running: `Checking ${noun} ×{n}`,
    done: `Checked ${noun} ×{n}`,
  },
});

describe("the burst line", () => {
  it("names up to three owners of one thing, then +N, no comma before and", () => {
    expect(line([withdrawal("Morpho"), withdrawal("Aave")])).toBe(
      "Prepared Morpho and Aave withdrawals",
    );
    expect(line(["Morpho", "Aave", "Spark"].map(withdrawal))).toBe(
      "Prepared Morpho, Aave and Spark withdrawals",
    );
    expect(line(["Morpho", "Aave", "Spark", "Euler"].map(withdrawal))).toBe(
      "Prepared Morpho, Aave, Spark +1 withdrawals",
    );
  });

  it("says the verb once for different things, then +N", () => {
    expect(line([write("USDC transfer"), write("ETH swap")])).toBe(
      "Prepared USDC transfer and ETH swap",
    );
    expect(
      line(
        ["USDC balance", "USDT balance", "DAI balance", "ETH balance"].map(
          (noun) => check(noun),
        ),
      ),
    ).toBe("Checked USDC balance, USDT balance, DAI balance +1");
  });

  it("adds a read of the same owner, in time order, naming the owner once", () => {
    expect(line([check("liquidity", "Aave", 2), withdrawal("Aave")])).toBe(
      "Checked Aave liquidity and prepared withdrawal",
    );
    // Another owner's read stays out.
    expect(line([check("liquidity", "Morpho", 2), withdrawal("Aave")])).toBe(
      "Prepared Aave withdrawal",
    );
  });

  it("joins two verbs of one tier, never a third, even with “and” in a phrase", () => {
    const found = step("Found", "JUP");
    expect(line([check("holdings"), found, step("Searched", "docs")])).toBe(
      "Checked holdings and found JUP",
    );
    expect(line([check("balance and history"), found])).toBe(
      "Checked balance and history and found JUP",
    );
  });

  it("gives up detail past 56 characters", () => {
    const long = (owner: string) =>
      write("concentrated liquidity withdrawal", owner);
    expect(line([long("Uniswap"), long("Aerodrome"), long("Balancer")])).toBe(
      "Prepared Uniswap +2 concentrated liquidity withdrawals",
    );
  });

  it("leads with the first lead step's icon, never a context step or an absorbed approval", () => {
    const activated = quiet("Activated", "Swap");
    const approve = write("USDT approval", undefined, {
      absorb: { kind: "approve", into: ["eip155:8453:0xrouter"] },
    });
    const swap = write("USDT swap", "Swap", {
      refs: ["call:2", "eip155:8453:0xrouter"],
    });
    expect(burstLine(groupRows(steps([activated, approve, swap])))).toEqual({
      text: "Prepared USDT swap",
      icon: "glyph:prepare",
    });
    expect(burstLine(groupRows(steps([activated])))).toBeNull();
  });

  it("falls back to the one step's title, else a neutral count", () => {
    const network = quiet("Checked", "network");
    expect(burstHeading(groupRows(steps([network])))).toEqual({
      text: "Checked network",
      icon: "glyph:network",
    });
    expect(burstHeading(groupRows(steps([network, network])))).toMatchObject({
      text: "2 steps",
      icon: "glyph:stack",
    });
  });

  it("never repeats an owner the phrase already says (G7)", () => {
    // s1: the noun names the package; s4: the verb is the package's own.
    expect(line([write("0xfde4…9bb2 swap to USDC", "Swap")])).toBe(
      "Prepared 0xfde4…9bb2 swap to USDC",
    );
    expect(
      line([step("Bridged", "0.008628 WETH", { owner: "Bridge", tier: 1 })]),
    ).toBe("Bridged 0.008628 WETH");
    // s5: "read SPL Token SPL Token program".
    expect(
      line([
        check("ETH balance"),
        step("Read", "SPL Token program", { owner: "SPL Token" }),
      ]),
    ).toBe("Checked ETH balance and read SPL Token program");
  });

  it("names the owner of an empty noun, never a stray comma (G7)", () => {
    const jupiter = write("", "Jupiter");
    const text = line([jupiter, write("Prepare transaction"), jupiter]);
    expect(text).toBe("Prepared Jupiter ×2 and Prepare transaction");
    expect(line([write("", "Swap"), jupiter])).toBe(
      "Prepared Swap and Jupiter",
    );
  });

  it("adds typed counts of one verb, never invents one", () => {
    const discarded = (n: number) =>
      step("Discarded", `${n} transactions`, {
        tier: 1,
        chips: [SOLANA, count(n, "transactions")],
      });
    expect(line([discarded(9), discarded(7)])).toBe(
      "Discarded 16 transactions",
    );
    const sent = (n: number) => step("Sent", `${n} transactions`, { tier: 0 });
    expect(line([sent(2), sent(2)])).toBe("Sent 2 transactions ×2");
  });

  it("joins with one rule: “and”, a lowercase verb, a thing said once (G9 D2-5)", () => {
    // s1: two verbs of one thing name it once.
    const simulated = step("Simulated", "Base USDT swap", { tier: 1 });
    expect(line([write("Base USDT swap"), simulated])).toBe(
      "Prepared and simulated Base USDT swap",
    );
    // s6: a verb-less title after "and" keeps the host's words, one space.
    const requested = step("", "Requested Base USDC swap", { tier: 1 });
    expect(line([simulated, requested])).toBe(
      "Simulated Base USDT swap and Requested Base USDC swap",
    );
    // s5: a retried write reads ×2 and joins with "and", never a comma.
    const swap = write("Jupiter SOL swap");
    expect(line([swap, write("Marinade SOL stake"), swap])).toBe(
      "Prepared Jupiter SOL swap ×2 and Marinade SOL stake",
    );
  });

  it("keeps an approval whose spender is its own token", () => {
    const usdc = `eip155:8453:${amount(BASE, "1", "USDC").address}`;
    const approve = write("USDC approval", undefined, {
      absorb: { kind: "approve", into: [usdc] },
      refs: ["call:1", usdc],
    });
    expect(line([check("USDC balance"), approve])).toBe(
      "Prepared USDC approval",
    );
  });
});

describe("the failed tally", () => {
  it("counts a commit that never reached the wallet in the host's words (G9 D2-1)", () => {
    const views = (...labels: string[]) =>
      labels.map((label) =>
        stepView(
          "commit",
          step("Requested", "swap", {
            chips: [status("failed", label)],
          }),
          true,
        ),
      );
    expect(failedTally(views("Not sent"))).toBe("1 not sent");
    expect(failedTally(views("Not sent", "Not sent"))).toBe("2 not sent");
    expect(failedTally(views("Not sent", "Reverted"))).toBe("2 failed");
    expect(failedTally(views())).toBeUndefined();
  });
});

describe("the Result chip", () => {
  it("shows a problem first, even of an absorbed simulation", () => {
    const failed = step("Simulated", "2 transactions", {
      tier: 1,
      absorb: { kind: "simulate", into: ["call:1"] },
      ...problem("Rpc unavailable"),
    });
    const swap = write("swap", undefined, {
      refs: ["call:1"],
      ...moved(amount(BASE, "5", "USDC")),
    });
    expect(result([swap, failed])).toBe("Rpc unavailable");
  });

  it("sums money that moves in one token, and shows none for several", () => {
    const send = (value: string, symbol: string) =>
      write("transfer", undefined, moved(amount(BASE, value, symbol)));
    expect(result([send("0.1", "USDC"), send("0.25", "USDC")])).toBe(
      "0.35 USDC",
    );
    expect(result([send("1", "USDC"), send("1", "USDT")])).toBeUndefined();
  });

  it("answers with what reads found: one asset, distinct holders, one measure", () => {
    const holdings = (n: number) =>
      step("Checked", "holdings", answer(count(n, "tokens")));
    expect(result([holdings(4)])).toBe("4 tokens");
    // Two holdings reads may count the same token twice: no total.
    expect(result([holdings(4), holdings(6)])).toBeUndefined();
    expect(result([check("USDC balance")])).toBeUndefined();

    const alike = group("g:0d3e8b1f6a29c475", "ETH balances");
    const eth = (on: typeof BASE, name: string, extra = {}) =>
      balance(on, "5", "ETH", name, extra);
    expect(result([eth(BASE, "A", alike), eth(BASE, "B", alike)])).toBe(
      "10 ETH",
    );
    // Not alike (no shared key), another chain, or one wallet twice: none.
    expect(result([eth(BASE, "A"), eth(BASE, "B")])).toBeUndefined();
    expect(
      result([eth(ETHEREUM, "A", alike), eth(ARBITRUM, "B", alike)]),
    ).toBeUndefined();
    expect(
      result([eth(BASE, "A", alike), eth(BASE, "A", alike)]),
    ).toBeUndefined();
    // One EVM holder in two cases is one holder; Solana keeps its case.
    const holder = "0x00000000000000000000000000000000000000ab";
    const at = (address: string, on = BASE) => {
      const symbol = on === SOLANA ? "SOL" : "USDC";
      return balance(on, "5", symbol, "x", {
        chips: [on, amount(on, "5", symbol), wallet("rabby", "x", address)],
        ...alike,
      });
    };
    expect(
      result([at(holder), at(holder.replace(/ab$/, "AB"))]),
    ).toBeUndefined();
    expect(result([at("AbcD", SOLANA), at("abcd", SOLANA)])).toBe("10 SOL");
  });
});

describe("a simulation's moved result", () => {
  const out = amount(BASE, "5", "USDC", { direction: "out", label: "−5 USDC" });
  const received = amount(BASE, "4.99", "USDT", {
    direction: "in",
    label: "+4.99 USDT",
  });
  const simulated = (into: string[], chip = out, extra = {}) =>
    step("Simulated", "transactions", {
      tier: 1,
      icon: "glyph:simulate",
      absorb: { kind: "simulate", into },
      result: { kind: "moved", chip, ...extra },
    });

  it("shows on the swap's row only, never on the approval before it", () => {
    const approval = step("Staged", "USDC approval", {
      tier: 1,
      refs: ["call:1", "eip155:8453:0xusdc"],
      absorb: { kind: "approve", into: ["eip155:8453:0xrouter"] },
    });
    const swap = step("Staged", "swap", {
      tier: 1,
      refs: ["call:2", "eip155:8453:0xrouter"],
    });
    const folded = foldMoved(
      steps([
        approval,
        swap,
        simulated(["call:1", "call:2"], out, { received }),
      ]),
    );
    expect(folded.map((s) => s.view.moved?.received?.label)).toEqual([
      undefined,
      "+4.99 USDT",
      undefined,
    ]);
  });

  it("counts one send once in the Result, simulated twice or then confirmed", () => {
    const send = step("Staged", "USDC transfer", { tier: 1, refs: ["call:1"] });
    const twice = [send, simulated(["call:1"]), simulated(["call:1"])];
    expect(burstResult(groupRows(foldMoved(steps(twice))))?.chip.label).toBe(
      "−5 USDC",
    );
    const receipt = step("Signed", "transaction", {
      tier: 0,
      icon: "glyph:sign",
      ...moved(out),
    });
    const confirmed = [send, simulated(["call:1"]), receipt];
    expect(
      burstResult(groupRows(foldMoved(steps(confirmed))))?.chip.label,
    ).toBe("−5 USDC");
  });
});

describe("grouping inside the dropdown", () => {
  const usdtGroup = group("g:5a1c0e9d2b7f4386", "USDT balance");
  const usdt = (on: typeof BASE, value: string, name: string, extra = {}) =>
    balance(on, value, "USDT", name, { ...usdtGroup, ...extra });

  it("folds identical consecutive reads from two on: shared chips and the sum", () => {
    const rows = groupRows(
      steps([
        usdt(BASE, "0", "A"),
        usdt(BASE, "2.5", "B"),
        usdt(BASE, "0", "C"),
        quiet("Checked", "network"),
      ]),
    );
    expect(rows.map((row) => row.kind)).toEqual(["group", "step"]);
    const folded = rows[0]!;
    if (folded.kind !== "group") throw new Error("not a group");
    expect(folded.view.title).toBe("Checked USDT balance ×3");
    expect(folded.view.chips.map((chip) => chip.label)).toEqual([
      "Base",
      "2.5 USDT",
    ]);
    expect(
      groupMembers(folded.steps).map((step) => step.view.chips[2]!.label),
    ).toEqual(["B", "A", "C"]);
    expect(
      line([
        usdt(BASE, "1", "A"),
        usdt(BASE, "1", "B"),
        usdt(SOLANA, "1", "C"),
      ]),
    ).toBe("Checked USDT balance ×3");
  });

  it("opens a group into each item's own subject and amount", () => {
    const [folded] = groupRows(
      steps([usdt(BASE, "2.5", "A"), usdt(BASE, "1", "B")]),
    );
    if (folded?.kind !== "group") throw new Error("not a group");
    expect(
      folded.steps.map((step) =>
        memberChips(step.view, folded.view).map((chip) => chip.label),
      ),
    ).toEqual([
      ["2.5 USDT", "A"],
      ["1 USDT", "B"],
    ]);
  });

  it("keeps failed, write, differently keyed and interrupted steps apart", () => {
    const kinds = (displays: Display[]) =>
      groupRows(steps(displays)).map((row) => row.kind);
    const failed = usdt(BASE, "0", "C", problem("Rpc unavailable"));
    expect(kinds([usdt(BASE, "1", "A"), failed])).toEqual(["step", "step"]);
    const deposit = write("USDC", "Vault", group("g:7c4f19a0e2b85d36", "x"));
    expect(kinds([deposit, deposit])).toEqual(["step", "step"]);
    // Keys are opaque: another case is another key.
    const other = usdt(BASE, "1", "D", group("G:5A1C0E9D2B7F4386", "x"));
    expect(kinds([usdt(BASE, "1", "A"), other])).toEqual(["step", "step"]);
    // Only consecutive rows fold.
    expect(
      kinds([usdt(BASE, "1", "A"), check("network"), usdt(BASE, "1", "B")]),
    ).toEqual(["step", "step", "step"]);
  });

  it("counts up while it runs", () => {
    const rows = groupRows(
      steps(
        ["A", "B", "C"].map((name) => usdt(BASE, "1", name)),
        false,
      ),
    );
    expect(rows[0]!.kind === "group" && rows[0]!.view.title).toBe(
      "Checking USDT balance ×3",
    );
  });

  it("totals only distinct holders of one asset, empties by exact units", () => {
    const same = groupRows(
      steps([1, 2, 3].map(() => usdt(BASE, "5", "Rabby"))),
    )[0]!;
    expect(
      same.kind === "group" && same.view.chips.map((c) => c.label),
    ).toEqual(["Base", "Rabby"]);
    const sol = (chip: ReturnType<typeof amount>, name: string) =>
      balance(SOLANA, "0", "SOL", name, {
        chips: [SOLANA, chip, wallet("phantom", name)],
        ...usdtGroup,
      });
    const lamport = amount(SOLANA, "<0.00000001", "SOL", {
      units: "1",
      decimals: 9,
      label: "<0.00000001 SOL",
    });
    const mixed = groupRows(
      steps([
        sol(lamport, "Dust"),
        sol(amount(SOLANA, "0", "SOL"), "Empty"),
        sol(amount(SOLANA, "2", "SOL"), "Full"),
      ]),
    )[0]!;
    expect(
      mixed.kind === "group" && mixed.view.chips.map((c) => c.label),
    ).toEqual(["Solana", "2 SOL"]);
    // The label is rounded; the exact total rides along for the hover.
    expect(mixed.kind === "group" && mixed.view.chips[1]).toMatchObject({
      whole: "2.000000001",
    });
  });
});

describe("chips and plain rows", () => {
  it("draws the icon the host sends; a pile of tokens draws its marks, a lookalike warns", () => {
    expect(chipIcon({ ...amount(BASE, "1", "PEPE"), vouched: false })).toBe(
      "token:pepe",
    );
    expect(chipIcon(count(3, "tokens"))).toBeUndefined();
    const claimed = {
      ...token(BASE, "aBasUSDC", "0x4e65"),
      icon: "token:generic",
      vouched: false,
    };
    expect(chipIcon(claimed)).toBe("token:generic");
    expect(
      chipIcon({ ...claimed, label: "0x4e65…c0ab", lookalike: true }),
    ).toBe("glyph:warning");
  });

  it("marks a token: a derivative's badge, else the symbol it claims for the generic disc", () => {
    const bridged = { ...amount(BASE, "1", "USDC.e"), badge: "token:usdc-e" };
    expect(chipMark(bridged)).toEqual({ badge: "token:usdc-e" });
    expect(
      chipMark({ ...amount(BASE, "3", "aBasUSDC"), vouched: false }),
    ).toEqual({ symbol: "aBasUSDC" });
    expect(
      chipMark({ ...token(BASE, "aBasUSDC", "0x4e65"), vouched: false }),
    ).toEqual({ symbol: "aBasUSDC" });
  });

  it("puts an amount's exact value on hover: whole tokens, else base units", () => {
    const chip = amount(BASE, "3", "USDC", { whole: "3.000424" });
    expect(chipTitle(chip)).toBe(`3.000424 USDC · ${chip.address}`);
    const raw = amount(BASE, "1,235 raw", "USDC", { units: "1234567" });
    expect(chipTitle(raw)).toBe(`1,234,567 raw USDC · ${raw.address}`);
  });

  it("sums only exact amounts of one vouched asset, in any order", () => {
    const both = (
      a: ReturnType<typeof amount>,
      b: ReturnType<typeof amount>,
    ) => {
      const ab = sumChips([a, b]);
      expect(sumChips([b, a])).toEqual(ab);
      return ab;
    };
    expect(
      both(amount(BASE, "1", "USDC"), amount(BASE, "2.5", "USDC")),
    ).toMatchObject({
      label: "3.5 USDC",
      symbol: "USDC",
      vouched: true,
    });
    // A count multiplies: "5 USDC ×2" + 3 USDC.
    const twice = amount(BASE, "5", "USDC", { count: 2 });
    expect(chipLabel(twice)).toBe("5 USDC ×2");
    expect(sumChips([twice, amount(BASE, "3", "USDC")])?.label).toBe("13 USDC");
    // The sum names the host's ticker, never words read off a label.
    expect(
      both(
        amount(BASE, "1", "USDC", { label: "1 USD Coin (bridged)" }),
        amount(BASE, "2", "USDC"),
      ),
    ).toMatchObject({ label: "3 USDC" });
    for (const other of [
      amount(ARBITRUM, "1", "USDC"), // USDC on two chains is two assets
      amount(BASE, "1", "USDC", { whole: undefined }), // not exact
      allowance(BASE, "USDC"), // `all` never adds
      amount(BASE, "1", "USDC", { symbol: undefined }), // no ticker
      amount(BASE, "1", "USDC", { symbol: "USDbC" }), // two tickers
      amount(BASE, "1", "USDC", { icon: "token:usdbc" }), // two logos
    ])
      expect(both(amount(BASE, "1", "USDC"), other)).toBeUndefined();
  });

  it("never adds money in to money out; a moved total keeps its sign", () => {
    const out = (value: string) =>
      amount(BASE, value, "USDC", {
        direction: "out",
        label: `−${value} USDC`,
      });
    const paid = sumChips([out("1"), out("2.5")]);
    expect(paid).toMatchObject({ label: "−3.5 USDC", direction: "out" });
    expect(chipExact(paid!)).toBe("−3.5 USDC");
    const received = amount(BASE, "1", "USDC", {
      direction: "in",
      label: "+1 USDC",
    });
    expect(sumChips([out("1"), received])).toBeUndefined();
  });

  it("makes a plain row of a step without display: its name and status", () => {
    expect(
      stepView("evm_get_block", undefined, true, { error: "Rpc unavailable" }),
    ).toMatchObject({
      icon: "glyph:tool",
      title: "evm_get_block",
      chips: [],
      outcome: "failed",
    });
    // A serialized error preview (a child agent's step) is a failure too.
    expect(
      stepView("evm_get_block", undefined, true, '{"error":"unavailable"}')
        .outcome,
    ).toBe("failed");
    // Without display nothing says it succeeded.
    expect(stepView("evm_get_logs", undefined, true, { ok: 1 }).outcome).toBe(
      "unknown",
    );
  });

  it("shows the host's title as given, running then done", () => {
    const display = step("Checked", "Aave USDC position", {
      title: "Checked Aave USDC position",
      source: "model",
    });
    expect(stepView("t", display, false).title).toBe(
      "Checked Aave USDC position…",
    );
    expect(stepView("t", display, true).title).toBe(
      "Checked Aave USDC position",
    );
  });
});
