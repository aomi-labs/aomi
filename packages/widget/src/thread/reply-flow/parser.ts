/**
 * The restricted Mermaid flowchart grammar a reply may draw:
 *
 *   flowchart LR
 *   A["{{out:t1/in}}"] -->|{{package:aomi/uniswap}} · 65%| B["{{out:t1/out}}"]
 *   A -->|{{package:aomi/aerodrome}} · 35%| B
 *
 * A header, then one statement per line: a node, or nodes joined by `-->`
 * with an optional `|label|`. A label is an entity reference or short plain
 * text, with at most one qualifier after a middle dot. Anything else (styles,
 * directives, links, HTML, subgraphs, other shapes) fails the whole parse:
 * the caller draws nothing rather than a guess.
 */

export type FlowDirection = "LR" | "TD";

/** `ref` is the ID inside `{{…}}`. A label has a `ref` or a `text`, never both. */
export type FlowLabel = { ref?: string; text?: string; note?: string };

export type FlowNode = { name: string; label: FlowLabel };

type Arrow = { from: string; to: string; label?: FlowLabel };

/** `step` is the layer the edge leaves. It always enters the next one. */
export type FlowEdge = Arrow & { step: number };

export type Flow = {
  direction: FlowDirection;
  edges: FlowEdge[];
  /** Nodes by step, in drawing order. */
  layers: FlowNode[][];
};

export type FlowFailure = "syntax" | "label" | "shape";

export type FlowParse =
  | { ok: true; flow: Flow }
  | { ok: false; reason: FlowFailure };

const MAX_NODES = 8;
const MAX_EDGES = 10;
const MAX_LAYERS = 5;
const MAX_PER_LAYER = 3;

const HEADER = /^(?:flowchart|graph)\s+(LR|TD|TB)$/;
const NODE =
  /\s*([A-Za-z][A-Za-z0-9_]{0,23})(?:\[(?:"([^"]*)"|([^"[\]|]*))\])?\s*/y;
const ARROW = /-->\s*(?:\|([^|]*)\|)?/y;
const REFERENCE = /^\{\{([a-z][a-z0-9_-]*:[^{}\s]{1,160})\}\}$/;
const PLAIN = /^[\p{L}\p{M}\p{N} $%+~.,/()'’′&:#-]{1,32}$/u;

class Reject extends Error {
  constructor(readonly reason: FlowFailure) {
    super(reason);
  }
}

function parseLabel(raw: string): FlowLabel {
  const [main = "", note, ...rest] = raw.split("·").map((part) => part.trim());
  if (rest.length > 0 || (note !== undefined && !PLAIN.test(note)))
    throw new Reject("label");
  const ref = REFERENCE.exec(main)?.[1];
  if (!ref && !PLAIN.test(main)) throw new Reject("label");
  return { ...(ref ? { ref } : { text: main }), ...(note ? { note } : {}) };
}

const sameLabel = (a: FlowLabel | undefined, b: FlowLabel | undefined) =>
  a?.ref === b?.ref && a?.text === b?.text && a?.note === b?.note;

function readStatements(lines: string[]) {
  // The first sight of a name fixes its order. A label may arrive later.
  const nodes = new Map<string, FlowLabel | undefined>();
  const edges: Arrow[] = [];

  for (const line of lines) {
    const source = line.replace(/;$/, "");
    let at = 0;
    const node = () => {
      NODE.lastIndex = at;
      const match = NODE.exec(source);
      if (!match) throw new Reject("syntax");
      at = NODE.lastIndex;
      const [, name = "", quoted, bare] = match;
      const text = quoted ?? bare;
      const known = nodes.get(name);
      if (text === undefined) {
        if (!nodes.has(name)) nodes.set(name, undefined);
      } else {
        const label = parseLabel(text);
        if (known && !sameLabel(known, label)) throw new Reject("label");
        nodes.set(name, label);
      }
      return name;
    };

    let from = node();
    while (at < source.length) {
      ARROW.lastIndex = at;
      const arrow = ARROW.exec(source);
      if (!arrow) throw new Reject("syntax");
      at = ARROW.lastIndex;
      const label = arrow[1] === undefined ? undefined : parseLabel(arrow[1]);
      const to = node();
      edges.push({ from, to, ...(label ? { label } : {}) });
      from = to;
    }
  }
  return { nodes, edges };
}

/** Steps by longest path, so every edge points forward. */
function assignLayers(names: string[], edges: Arrow[]) {
  const depth = new Map(names.map((name) => [name, 0]));
  for (let pass = 0; pass <= names.length; pass += 1) {
    let moved = false;
    for (const edge of edges) {
      const next = depth.get(edge.from)! + 1;
      if (next > depth.get(edge.to)!) {
        depth.set(edge.to, next);
        moved = true;
      }
    }
    if (!moved) break;
    if (pass === names.length) throw new Reject("shape"); // a cycle
  }
  // A late input sits just before the step it joins, not in the first one.
  for (const name of names) {
    if (edges.some((edge) => edge.to === name)) continue;
    const targets = edges
      .filter((edge) => edge.from === name)
      .map((edge) => depth.get(edge.to)!);
    if (targets.length > 0) depth.set(name, Math.min(...targets) - 1);
  }
  return depth;
}

function build(direction: FlowDirection, lines: string[]): Flow {
  const { nodes, edges } = readStatements(lines);
  const names = [...nodes.keys()];
  if (edges.length === 0 || edges.length > MAX_EDGES) throw new Reject("shape");
  if (names.length > MAX_NODES) throw new Reject("shape");

  const depth = assignLayers(names, edges);
  const stray = names.some(
    (name) => !edges.some((edge) => edge.from === name || edge.to === name),
  );
  const repeated = edges.some((edge, index) =>
    edges.some(
      (other, earlier) =>
        earlier < index &&
        other.from === edge.from &&
        other.to === edge.to &&
        sameLabel(other.label, edge.label),
    ),
  );
  const skips = edges.some(
    (edge) => depth.get(edge.to)! !== depth.get(edge.from)! + 1,
  );
  if (stray || repeated || skips) throw new Reject("shape");

  const count = Math.max(...depth.values()) + 1;
  if (count > MAX_LAYERS) throw new Reject("shape");
  const layers: FlowNode[][] = Array.from({ length: count }, () => []);
  for (const name of names)
    // An unlabelled node shows its own name, as Mermaid does.
    layers[depth.get(name)!]!.push({
      name,
      label: nodes.get(name) ?? { text: name },
    });
  if (layers.some((layer) => layer.length > MAX_PER_LAYER))
    throw new Reject("shape");

  // Keep each node near what feeds it, so arrows cross as little as possible.
  for (let step = 1; step < layers.length; step += 1) {
    const before = layers[step - 1]!.map((node) => node.name);
    const pull = (node: FlowNode) => {
      const feeds = edges
        .filter((edge) => edge.to === node.name)
        .map((edge) => before.indexOf(edge.from));
      return feeds.reduce((sum, index) => sum + index, 0) / feeds.length;
    };
    const order = new Map(layers[step]!.map((node) => [node.name, pull(node)]));
    layers[step]!.sort((a, b) => order.get(a.name)! - order.get(b.name)!);
  }
  return {
    direction,
    edges: edges.map((edge) => ({ ...edge, step: depth.get(edge.from)! })),
    layers,
  };
}

/** `body` is the fence content, without the fence or its language. */
export function parseFlow(body: string): FlowParse {
  const lines = body
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const heading = HEADER.exec(lines.shift() ?? "")?.[1];
  if (!heading) return { ok: false, reason: "syntax" };
  try {
    return {
      ok: true,
      flow: build(heading === "LR" ? "LR" : "TD", lines),
    };
  } catch (error) {
    if (error instanceof Reject) return { ok: false, reason: error.reason };
    throw error;
  }
}
