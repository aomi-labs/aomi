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

  it.each([
    ["no header", "A --> B"],
    ["another diagram", "sequenceDiagram\nA->>B: hi"],
    ["a style line", "flowchart LR\nA --> B\nstyle A fill:#f00"],
    ["a class", "flowchart LR\nA:::danger --> B"],
    ["a click handler", 'flowchart LR\nA --> B\nclick A callback "tip"'],
    ["a directive", "flowchart LR\n%%{init: {}}%%\nA --> B"],
    ["a subgraph", "flowchart LR\nsubgraph one\nA --> B\nend"],
    ["another shape", "flowchart LR\nA(Round) --> B"],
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
    ["text around a reference", 'A["Send {{asset:usdc}}"] --> B'],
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
    ["four nodes in one step", "A --> B\nA --> C\nA --> D\nA --> E"],
    ["six steps", "A --> B --> C --> D --> E --> F"],
  ])("rejects %s as a shape", (_, lines) => {
    expect(reason(`flowchart LR\n${lines}`)).toBe("shape");
  });
});
