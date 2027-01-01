import { rulesDraft } from "@aomi-labs/client";
import { describe, expect, it } from "vitest";
import {
  addressFamily,
  amountFits,
  askEveryTime,
  countOf,
  dropEntry,
  dropEverywhere,
  editLimit,
  entryViews,
  everywhereLimits,
  grouped,
  newLimit,
  putEntry,
  putEverywhere,
  readyLimits,
  tokenLabel,
  withAsked,
} from "./rules-model";
import {
  ARBITRUM,
  BASE,
  CATALOG,
  entry,
  FRIEND,
  limit,
  rulesOf,
} from "./test-fixtures";

const three = [
  limit("a", { token: "usdc" }),
  limit("b", { token: "eth" }),
  limit("c", { token: "weth" }),
];

describe("what a chain says", () => {
  const use = (chain: string, used: string, left: string) => ({
    chain,
    used,
    left,
    read_at: 1,
  });

  it("counts what stops a trade first, and names the chain", () => {
    const rules = rulesOf({ everywhere: [limit("a")] }, { a: "40" });
    const [cover] = rules.coverage.everywhere;
    const count = () => countOf(everywhereLimits(rules, CATALOG)[0]!);
    cover!.per_chain = [use(BASE, "30", "70"), use(ARBITRUM, "0", "100")];
    expect(count()).toEqual({ used: "40", left: "60", of: "100" });
    // Its week began later, and it still holds the amount from before.
    cover!.per_chain = [use(BASE, "60.25", "19.75"), use(ARBITRUM, "0", "100")];
    expect(count()).toEqual({
      used: "60.25",
      left: "19.75",
      of: "80",
      chain: BASE,
    });
  });

  it("names a chain it can't read only where that chain counts", () => {
    const rules = rulesOf({
      everywhere: [limit("a"), limit("b", { per: "transaction" })],
      apps: [
        entry("aave", { limits: [limit("x")] }),
        entry("uniswap", { chains: [ARBITRUM] }),
      ],
      addresses: [entry(FRIEND, { limits: [limit("y")] })],
    });
    rules.coverage.unread = [BASE];
    expect(
      everywhereLimits(rules, CATALOG).map(({ cover }) => cover.unread),
    ).toEqual([[BASE], []]);
    const [aave, uniswap] = entryViews(rules, "app");
    expect(aave!.access.unread).toEqual([BASE]);
    expect(aave!.limits[0]!.cover.unread).toEqual([]);
    expect(uniswap!.access.unread).toEqual([]);
    const [friend] = entryViews(rules, "address");
    expect(friend!.limits[0]!.cover.unread).toEqual([BASE]);
  });

  it("asks for a first signature only where the catalog says a chain can", () => {
    const rules = rulesOf({
      everywhere: [limit("a")],
      apps: [entry("aave"), entry("uniswap"), entry("aave", { access: "ask" })],
      addresses: [entry(FRIEND)],
    });
    const catalog = {
      ...CATALOG,
      apps: CATALOG.apps.map((app) => ({
        ...app,
        protectable: app.id === "aave" ? [BASE] : [],
      })),
    };
    const { coverage } = withAsked(rules, catalog, [BASE, ARBITRUM]);
    expect(coverage.everywhere[0]!.waiting).toEqual([BASE, ARBITRUM]);
    expect(coverage.apps.map(({ access }) => access.waiting)).toEqual([
      [BASE],
      [],
      [],
    ]);
    expect(coverage.addresses[0]!.access.waiting).toEqual([BASE]);
  });
});

describe("the order of a list", () => {
  it("puts the limit that is almost used up first", () => {
    const views = everywhereLimits(
      rulesOf({ everywhere: three }, { a: "10", b: "95", c: "50" }),
      CATALOG,
    );
    expect(views.map(({ limit }) => limit.id)).toEqual(["b", "c", "a"]);
  });

  it("puts what waits for the owner before everything else", () => {
    const rules = rulesOf({ everywhere: three }, { b: "95" });
    rules.coverage.everywhere[2]!.waiting = ["eip155:8453"];
    expect(
      everywhereLimits(rules, CATALOG).map(({ limit }) => limit.id),
    ).toEqual(["c", "b", "a"]);
  });

  it("orders apps by their fullest limit and keeps each with its own numbers", () => {
    const views = entryViews(
      rulesOf(
        {
          apps: [
            entry("uniswap", { limits: [limit("u")] }),
            entry("aave", { limits: [limit("x"), limit("y")] }),
          ],
        },
        { u: "20", x: "5", y: "80" },
      ),
      "app",
    );
    expect(
      views.map(({ name, limits }) => [
        name,
        limits.map(({ limit, cover }) => `${limit.id} ${cover.used}`),
      ]),
    ).toEqual([
      ["Aave", ["y 80", "x 5"]],
      ["Uniswap", ["u 20"]],
    ]);
  });

  it("names an address without a name by the address", () => {
    const [view] = entryViews(
      rulesOf({ addresses: [entry(FRIEND)] }),
      "address",
    );
    expect(view!.name).toMatch(/^0x4e27…0001$/i);
  });
});

describe("a limit being typed", () => {
  it.each([
    ["1.5", true],
    [" 200 ", true],
    ["0", false],
    ["", false],
    ["1,5", false],
    ["1e3", false],
    ["-1", false],
  ])("takes %j: %s", (amount, fits) => {
    expect(amountFits(amount)).toBe(fits);
  });

  it("is ready once every amount is, without the form's own key", () => {
    const typed = newLimit("spend");
    expect(readyLimits([typed])).toBeNull();
    expect(readyLimits([{ ...typed, amount: " 5 " }])).toEqual([
      { action: "spend", token: "usdc", amount: "5", per: "week" },
    ]);
    expect(readyLimits([editLimit(limit("a"))])).toEqual([
      { id: "a", action: "spend", token: "usdc", amount: "100", per: "week" },
    ]);
  });
});

describe("an edit", () => {
  const draft = rulesDraft(
    rulesOf({ everywhere: three, apps: [entry("aave"), entry("uniswap")] }),
  ).rules;

  it("keeps a changed limit in its place and adds new ones at the end", () => {
    const [, second] = draft.everywhere;
    const fresh = {
      action: "spend",
      token: "sol",
      amount: "1",
      per: "day",
    } as const;
    const next = putEverywhere([{ ...second!, amount: "7" }, fresh])(draft);
    expect(next.everywhere).toEqual([
      draft.everywhere[0],
      { ...second, amount: "7" },
      draft.everywhere[2],
      fresh,
    ]);
    expect(next.apps).toEqual(draft.apps);
  });

  it("touches only its own row", () => {
    const [aave, uniswap] = draft.apps;
    const edited = { ...aave!, access: "ask" as const };
    expect(putEntry("app", edited, "aave")(draft).apps).toEqual([
      edited,
      uniswap,
    ]);
    expect(askEveryTime("app", "aave")(draft).apps).toEqual([edited, uniswap]);
    expect(dropEntry("app", "aave")(draft).apps).toEqual([uniswap]);
    expect(dropEverywhere("b")(draft).everywhere.map(({ id }) => id)).toEqual([
      "a",
      "c",
    ]);
  });
});

it("reads addresses and tokens", () => {
  expect(addressFamily(FRIEND)).toBe("evm");
  expect(addressFamily("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")).toBe(
    "solana",
  );
  expect(addressFamily("0x12")).toBeNull();
  expect(tokenLabel("usdc", CATALOG)).toBe("USDC");
  expect(tokenLabel(`eip155:8453/${FRIEND}`, CATALOG)).toMatch(
    /^0x4e27…0001$/i,
  );
  expect(grouped("1234567.50")).toBe("1,234,567.50");
});
