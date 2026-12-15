import { describe, expect, it } from "vitest";

import { readFlow } from "@aomi-labs/client/trace";

const USDC = "token:eip155:8453/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const BASE = "chain:eip155:8453";
const stop = (entity: string, amount: string) => ({
  entity,
  amount,
  chain: BASE,
});

const known = new Set([
  "asset:usdc",
  "asset:eth",
  "wallet:w_2",
  "position:p3",
  "package:aomi/aave",
  "package:aomi/uniswap",
  "package:aomi/aerodrome",
  BASE,
]);

function resolver(results: Record<string, unknown> = {}) {
  return (id: string) => results[id] ?? (known.has(id) ? { id } : undefined);
}

const hops = {
  "out:t1/in": stop(USDC, "3000"),
  "out:t1/mid": stop("asset:weth", "0.982"),
  "out:t1/out": stop("asset:cbbtc", "0.03142"),
  "out:t1/route": {
    edges: [
      { from: "out:t1/in", to: "out:t1/mid", venue: "package:aomi/aerodrome" },
      { from: "out:t1/mid", to: "out:t1/out", venue: "package:aomi/uniswap" },
    ],
    minimum: "0.03126 cbBTC",
  },
};
const split = {
  "out:t1/in": stop(USDC, "2000"),
  "out:t1/out": stop("asset:eth", "0.6498"),
  "out:t1/route": {
    edges: [
      {
        from: "out:t1/in",
        to: "out:t1/out",
        venue: "package:aomi/uniswap",
        share: "65%",
      },
      {
        from: "out:t1/in",
        to: "out:t1/out",
        venue: "package:aomi/aerodrome",
        share: "35%",
      },
    ],
  },
};

const HOPS = [
  "flowchart LR",
  'A["{{out:t1/in}}"] -->|{{package:aomi/aerodrome}}| B["{{out:t1/mid}}"]',
  'B -->|{{package:aomi/uniswap}}| C["{{out:t1/out}}"]',
];
const SPLIT = [
  "flowchart LR",
  'A["{{out:t1/in}}"] -->|{{package:aomi/uniswap}} · 65%| B["{{out:t1/out}}"]',
  "A -->|{{package:aomi/aerodrome}} · 35%| B",
];
const read = (lines: string[], results?: Record<string, unknown>) =>
  readFlow(lines.join("\n"), resolver(results));
const outcome = (lines: string[], results?: Record<string, unknown>) => {
  const result = read(lines, results);
  return result.ok ? "ok" : result.reason;
};
const swap = (lines: string[], from: string, to: string) =>
  lines.map((line) => line.replace(from, to));

describe("readFlow with a quote", () => {
  it("ignores presentation but rejects optional legs in a quote", () => {
    expect(outcome([...HOPS, "style A fill:#345"], hops)).toBe("ok");
    expect(outcome(swap(HOPS, "-->", "-.->"), hops)).toBe("mismatch");
    expect(
      outcome([...swap(SPLIT, "65%", "64%"), "class A token"], split),
    ).toBe("mismatch");
  });

  it("checks every reference and never treats mixed labels as quoted stops", () => {
    const lines = [
      "flowchart LR",
      'A["Send {{asset:usdc}} on {{chain:eip155:8453}}"] --> B',
    ];
    expect(outcome(lines)).toBe("ok");
    expect(outcome(swap(lines, BASE, "chain:unknown"))).toBe("unknown");
    expect(outcome(swap(lines, BASE, "out:t1/in"), hops)).toBe("mismatch");
    expect(
      outcome(swap(HOPS, "{{out:t1/in}}", "Mock: {{out:t1/in}}"), hops),
    ).toBe("mismatch");
  });

  it("binds a path that matches every leg", () => {
    const result = read(HOPS, hops);
    expect(result.ok && result.quote).toEqual({
      stops: new Map([
        ["A", hops["out:t1/in"]],
        ["B", hops["out:t1/mid"]],
        ["C", hops["out:t1/out"]],
      ]),
      minimum: "0.03126 cbBTC",
    });
  });

  it("binds a split whatever order the legs are written in", () => {
    expect(outcome(SPLIT, split)).toBe("ok");
    expect(
      outcome(
        [
          SPLIT[0]!,
          SPLIT[2]!
            .replace("A", 'A["{{out:t1/in}}"]')
            .replace(/B$/, 'B["{{out:t1/out}}"]'),
          "A -->|{{package:aomi/uniswap}} · 65%| B",
        ],
        split,
      ),
    ).toBe("ok");
    expect(outcome(swap(SPLIT, "· 65%", "·65 %"), split)).toBe("ok");
  });

  it.each([
    ["a changed share", swap(SPLIT, "65%", "60%"), split],
    ["a dropped share", swap(SPLIT, " · 65%", ""), split],
    [
      "a share the quote never gave",
      swap(HOPS, "aerodrome}}", "aerodrome}} · 50%"),
      hops,
    ],
    ["another venue", swap(HOPS, "aomi/aerodrome", "aomi/uniswap"), hops],
    [
      "a venue written as text",
      swap(HOPS, "{{package:aomi/aerodrome}}", "Aerodrome"),
      hops,
    ],
    ["an unnamed leg", swap(HOPS, "|{{package:aomi/aerodrome}}|", ""), hops],
    [
      "a reversed leg",
      [
        "flowchart LR",
        'B["{{out:t1/mid}}"] -->|{{package:aomi/aerodrome}}| A["{{out:t1/in}}"]',
        'B -->|{{package:aomi/uniswap}}| C["{{out:t1/out}}"]',
      ],
      hops,
    ],
    [
      "a skipped stop",
      [
        "flowchart LR",
        'A["{{out:t1/in}}"] -->|{{package:aomi/aerodrome}}| C["{{out:t1/out}}"]',
      ],
      hops,
    ],
    ["a missing leg", [HOPS[0]!, HOPS[1]!], hops],
    [
      "an extra leg",
      [...HOPS, 'C -->|{{package:aomi/aave}}| D["{{out:t1/mid}}"]'],
      hops,
    ],
    [
      "a stop with a qualifier",
      swap(HOPS, "{{out:t1/mid}}", "{{out:t1/mid}} · Base"),
      hops,
    ],
    [
      "a concept among the stops",
      swap(HOPS, "{{out:t1/mid}}", "{{asset:eth}}"),
      hops,
    ],
    ["a plain stop", swap(HOPS, '"{{out:t1/mid}}"', "WETH"), hops],
    [
      "one stop drawn twice",
      [
        "flowchart LR",
        'A["{{out:t1/in}}"] -->|{{package:aomi/uniswap}} · 65%| C["{{out:t1/out}}"]',
        'B["{{out:t1/in}}"] -->|{{package:aomi/aerodrome}} · 35%| C',
      ],
      split,
    ],
    [
      "two sources",
      swap(HOPS, "out:t1/out", "out:t2/out"),
      { ...hops, "out:t2/out": hops["out:t1/out"] },
    ],
    [
      "a result that is not a stop",
      HOPS,
      { ...hops, "out:t1/mid": { apy: "5.12" } },
    ],
    [
      "a stop without its amount",
      HOPS,
      { ...hops, "out:t1/mid": { entity: "asset:weth", chain: BASE } },
    ],
    ["a summary without legs", HOPS, { ...hops, "out:t1/route": undefined }],
    [
      "a malformed route",
      HOPS,
      { ...hops, "out:t1/route": { edges: [{ from: "out:t1/in" }] } },
    ],
    ["an unknown quote", HOPS, {}],
    [
      "a malformed result ID",
      swap(HOPS, "out:t1/mid", "out:t1/mid/extra"),
      hops,
    ],
  ])("skips %s", (_, lines, results) => {
    expect(outcome(lines, results)).toBe("mismatch");
  });
});

describe("readFlow with a concept", () => {
  const BRANCH = [
    "flowchart LR",
    'A["{{asset:usdc}}"] -->|Supply| B["{{package:aomi/aave}}"]',
    'A -->|Pair with ETH| C["{{package:aomi/uniswap}}"]',
  ];

  it("needs only known entities and never gains amounts", () => {
    // The quote is in scope, but nothing in the drawing cites it.
    const result = read(BRANCH, split);
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.quote).toBeUndefined();
    expect(outcome(["flowchart TD", "A[Deposit] -->|then| B[Earn]"])).toBe(
      "ok",
    );
  });

  it("skips an unknown entity on a node or an edge", () => {
    expect(outcome(swap(BRANCH, "asset:usdc", "asset:usdx"))).toBe("unknown");
    expect(outcome(swap(BRANCH, "Supply", "{{package:aomi/nope}}"))).toBe(
      "unknown",
    );
  });

  it("passes a parse failure through", () => {
    expect(outcome(["flowchart LR", "A --> B", "click A callback"])).toBe(
      "syntax",
    );
  });
});
