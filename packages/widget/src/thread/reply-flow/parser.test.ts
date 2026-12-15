import { describe, expect, it } from "vitest";

import { type Flow, parseFlow } from "./parser";

const flow = (...lines: string[]): Flow => {
  const parsed = parseFlow(["flowchart LR", ...lines].join("\n"));
  if (!parsed.ok) throw new Error(`rejected: ${parsed.reason}`);
  return parsed.flow;
};
const reason = (body: string) => {
  const parsed = parseFlow(body);
  return parsed.ok ? "ok" : parsed.reason;
};
const shape = (parsed: Flow) =>
  parsed.layers.map((layer) => layer.map((node) => node.name).join(""));

describe("parseFlow", () => {
  it("uses the same reference grammar and length limit as prose", () => {
    const link = (id: string) =>
      reason(`flowchart LR\nA["{{${id}}}"] --> B[End]`);
    const longest = "position:" + "a".repeat(231);
    expect(link(longest)).toBe("ok");
    expect(link(longest + "x")).toBe("label");
    expect(link("out:missing-key")).toBe("label");
  });

  it("reads entity nodes, venue edges and shares", () => {
    const parsed = flow(
      'A["{{out:t1/in}}"] -->|{{package:aomi/uniswap}} · 65%| B["{{out:t1/out}}"]',
      "A -->|{{package:aomi/aerodrome}} · 35%| B",
    );
    expect(shape(parsed)).toEqual(["A", "B"]);
    expect(parsed.layers[0]![0]!.label).toEqual({ ref: "out:t1/in" });
    expect(parsed.edges).toEqual([
      {
        from: "A",
        to: "B",
        step: 0,
        label: { ref: "package:aomi/uniswap", note: "65%" },
      },
      {
        from: "A",
        to: "B",
        step: 0,
        label: { ref: "package:aomi/aerodrome", note: "35%" },
      },
    ]);
  });

  it("reads plain labels, qualifiers and long identities", () => {
    const parsed = flow(
      'A["{{wallet:w_2}}"] -->|Swap| B["{{asset:usdc}} · Base"]',
      "B --> C[Lending]",
      'C --> D["{{token:eip155:8453/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913}}"]',
    );
    expect(parsed.layers.flat().map((node) => node.label)).toEqual([
      { ref: "wallet:w_2" },
      { ref: "asset:usdc", note: "Base" },
      { text: "Lending" },
      { ref: "token:eip155:8453/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
    ]);
    expect(parsed.edges[1]).toEqual({ from: "B", to: "C", step: 1 });
  });

  it("lays out a chain, a fork, a merge and parallel lanes", () => {
    expect(shape(flow("A[One] --> B[Two] --> C[Three]"))).toEqual([
      "A",
      "B",
      "C",
    ]);
    expect(shape(flow("A[One] --> B[Two]", "A --> C[Three]"))).toEqual([
      "A",
      "BC",
    ]);
    expect(shape(flow("A[One] --> C[Three]", "B[Two] --> C"))).toEqual([
      "AB",
      "C",
    ]);
    expect(shape(flow("A --> B --> D", "A --> C --> D", "D --> E"))).toEqual([
      "A",
      "BC",
      "D",
      "E",
    ]);
  });

  it("places a late input next to the step it joins", () => {
    expect(shape(flow("A --> B --> C", "X --> C"))).toEqual(["A", "BX", "C"]);
  });

  it("orders a step by what feeds it", () => {
    // C is named first but hangs off B, the lower of the two sources.
    expect(shape(flow("C[Three]", "D[Four]", "A --> D", "B --> C"))).toEqual([
      "AB",
      "DC",
    ]);
  });

  it("accepts the Mermaid spellings models use", () => {
    expect(reason("graph TD\nA[Start] --> B[End];")).toBe("ok");
    const parsed = parseFlow("flowchart TB\n\n  A --> B\n");
    expect(parsed.ok && parsed.flow.direction).toBe("TD");
    // Declared first, joined later.
    expect(shape(flow('A["{{asset:eth}}"]', "B[Pool]", "A --> B"))).toEqual([
      "A",
      "B",
    ]);
  });

  it("keeps the complete wallet fork while discarding model styling", () => {
    const source = `flowchart LR
    W["Example wallet"] -->|1,000| U["{{asset:USDC}}"]
    W -->|0.5| E["{{asset:ETH}}"]
    W -->|10| S["{{asset:SOL}}"]

    U -->|600| A["{{package:aomi/aave}}"]
    U -->|400| M["{{package:aomi/morpho}}"]
    E -->|Stake| L["{{package:aomi/lido}}"]
    S -->|Supply| K["{{package:aomi/kamino}}"]

    classDef token fill:#e8f4ff,stroke:#3182ce,color:#153e75
    classDef protocol fill:#eee8ff,stroke:#805ad5,color:#44337a
    class U,E,S token
    class A,M,L,K protocol`;
    const parsed = parseFlow(source);
    expect(parsed).toEqual(parseFlow(source.split("classDef")[0]!));
    expect(parsed.ok && shape(parsed.flow)).toEqual(["W", "UES", "AMLK"]);
  });

  it("recognizes comments, common labels and annotations without importing presentation", () => {
    const parsed = flow(
      "%% provider alternatives",
      "A(Wallet):::source -- Stake --> B[Pool]:::target",
      "A -. Fallback .-> C[Refund]",
      "B -.->|After 1 day| D",
      "style A fill:#abc;",
      "linkStyle 0 stroke:#223344,stroke-width:3px",
    );
    expect(parsed.layers[0]![0]!.label).toEqual({ text: "Wallet" });
    expect(parsed.edges.map((e) => [e.label?.text, !!e.dotted])).toEqual([
      ["Stake", false],
      ["Fallback", true],
      ["After 1 day", true],
    ]);
    expect(JSON.stringify(parsed)).not.toContain("#abc");
  });

  it("allows six steps, twelve nodes and sixteen edges at the limits", () => {
    expect(shape(flow("A --> B --> C --> D --> E --> F"))).toHaveLength(6);
    const layers = ["ABC", "DEF", "GHI", "JKL"];
    const lanes = layers
      .slice(1)
      .flatMap((step, i) =>
        [...step].map((id, j) => layers[i]![j] + " --> " + id),
      );
    const more = [
      "A --> E",
      "B --> F",
      "C --> D",
      "D --> H",
      "E --> I",
      "F --> G",
      "G --> K",
      "H --> L",
    ];
    expect(flow(...lanes, ...more.slice(0, 7)).edges).toHaveLength(16);
    expect(reason(["flowchart LR", ...lanes, ...more].join("\n"))).toBe(
      "shape",
    );
    expect(reason(["flowchart LR", ...lanes, "K --> M"].join("\n"))).toBe(
      "shape",
    );
  });

  it.each([
    ["no header", "A --> B"],
    ["another diagram", "sequenceDiagram\nA->>B: hi"],
    [
      "an edge hidden after a style",
      "flowchart LR\nA --> B\nstyle A fill:#abc; B --> C",
    ],
    [
      "an edge on a class line",
      "flowchart LR\nA --> B\nclass A hidden B --> C",
    ],
    [
      "a handler after a class",
      "flowchart LR\nA --> B\nclass A danger; click A fn",
    ],
    ["a click handler", 'flowchart LR\nA --> B\nclick A callback "tip"'],
    ["a directive", "flowchart LR\n%%{init: {}}%%\nA --> B"],
    ["a subgraph", "flowchart LR\nsubgraph one\nA --> B\nend"],
    ["an unclosed shape", "flowchart LR\nA(Round --> B"],
    ["another arrow", "flowchart LR\nA --- B"],
    ["a dangling arrow", "flowchart LR\nA -->"],
  ])("rejects %s as syntax", (_, body) => {
    expect(reason(body)).toBe("syntax");
  });

  it.each([
    ["HTML", 'A["<img src=x onerror=alert(1)>"] --> B'],
    ["a line break tag", 'A["One<br/>Two"] --> B'],
    ["a link", 'A["[site](https://example.com)"] --> B'],
    ["an unclosed reference", 'A["{{asset:usdc"] --> B'],
    ["two qualifiers", 'A["{{asset:usdc}} · Base · Main"] --> B'],
    ["a reference as a qualifier", 'A["Base · {{asset:usdc}}"] --> B'],
    ["markup around a reference", 'A["<b>{{asset:usdc}}</b>"] --> B'],
    [
      "an incomplete second reference",
      'A["{{asset:usdc}} on {{chain:1"] --> B',
    ],
    ["too many entities", 'A["{{asset:a}} {{asset:b}} {{asset:c}}"] --> B'],
    [
      "changed prose",
      'A["Send {{asset:usdc}}"] --> B\nA["Get {{asset:usdc}}"] --> C',
    ],
    ["a long label", `A["${"x".repeat(33)}"] --> B`],
    ["two labels for one node", "A[One] --> B\nA[Two] --> C"],
  ])("rejects %s as a label", (_, line) => {
    expect(reason(`flowchart LR\n${line}`)).toBe("label");
  });

  it.each([
    ["no arrows", "A[One]"],
    ["a cycle", "A --> B --> A"],
    ["a self loop", "A --> A"],
    ["an edge that skips a step", "A --> B --> C\nA --> C"],
    ["an unconnected node", "A --> B\nC[Alone]"],
    ["a repeated edge", "A -->|Swap| B\nA -->|Swap| B"],
    ["five nodes in one step", "A --> B\nA --> C\nA --> D\nA --> E\nA --> F"],
    ["seven steps", "A --> B --> C --> D --> E --> F --> G"],
  ])("rejects %s as a shape", (_, lines) => {
    expect(reason(`flowchart LR\n${lines}`)).toBe("shape");
  });
});
