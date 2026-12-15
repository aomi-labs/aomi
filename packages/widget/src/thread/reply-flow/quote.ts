import { parseAomiReference } from "@aomi-labs/client";
import { type Flow, type FlowFailure, parseFlow } from "./parser";

/** What `resolve("out:<id>/<field>")` returns for one stop on a quoted path. */
export type QuoteStop = { entity: string; amount: string; chain: string };

/** What `resolve("out:<id>/route")` returns: every leg of the quoted path. */
export type QuoteRoute = {
  edges: Array<{ from: string; to: string; venue: string; share?: string }>;
  minimum?: string;
};

export type Resolve = (id: string) => unknown;

/** `stops` is keyed by node name. */
export type FlowQuote = {
  stops: Map<string, QuoteStop>;
  minimum?: string;
  minimumToken?: { entity: string; source: string; amount: string };
};

export type ReadFlow =
  /** `quote` is set only when the whole drawing matches one quote. */
  | { ok: true; flow: Flow; quote?: FlowQuote }
  | { ok: false; reason: FlowFailure | "unknown" | "mismatch" };

const QUOTE_REF = /^out:([A-Za-z0-9_-]+)\/[A-Za-z0-9_-]+$/;

const text = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

function asStop(value: unknown): QuoteStop | null {
  if (!record(value)) return null;
  const { entity, amount, chain } = value;
  return text(entity) && text(amount) && text(chain)
    ? { entity, amount, chain }
    : null;
}

function asRoute(value: unknown): QuoteRoute | null {
  if (!record(value) || !Array.isArray(value.edges)) return null;
  const edges: QuoteRoute["edges"] = [];
  for (const edge of value.edges) {
    if (!record(edge)) return null;
    const { from, to, venue, share } = edge;
    if (!text(from) || !text(to) || !text(venue)) return null;
    if (share !== undefined && !text(share)) return null;
    edges.push({ from, to, venue, ...(share ? { share } : {}) });
  }
  if (edges.length === 0) return null;
  if (value.minimum !== undefined && !text(value.minimum)) return null;
  return { edges, ...(value.minimum ? { minimum: value.minimum } : {}) };
}

const leg = (from?: string, venue?: string, to?: string, share?: string) =>
  JSON.stringify([from, venue, to, share?.replace(/\s/g, "") ?? ""]);

/**
 * A drawing that names any quote result must be that quote and nothing else:
 * the same stops, the same directed legs, venues and shares, all from one
 * source. A plain or renamed stop, a missing leg or a changed share fails it.
 */
function matchQuote(
  flow: Flow,
  source: string,
  resolve: Resolve,
): FlowQuote | null {
  const route = asRoute(resolve(`out:${source}/route`));
  if (!route) return null;

  const stops = new Map<string, QuoteStop>();
  const refs = new Map<string, string>();
  for (const { name, label } of flow.layers.flat()) {
    const stop = label.ref && !label.note ? asStop(resolve(label.ref)) : null;
    if (!stop) return null;
    stops.set(name, stop);
    refs.set(name, label.ref!);
  }
  // One stop drawn twice would turn a split into a merge.
  if (new Set(refs.values()).size !== refs.size) return null;

  const offered = route.edges
    .map((edge) => leg(edge.from, edge.venue, edge.to, edge.share))
    .sort();
  const given = flow.edges
    .map((edge) =>
      leg(
        refs.get(edge.from),
        edge.label?.ref,
        refs.get(edge.to),
        edge.label?.note,
      ),
    )
    .sort();
  if (
    offered.length !== given.length ||
    !offered.every((value, index) => value === given[index])
  )
    return null;
  const quote: FlowQuote = { stops };
  if (route.minimum) {
    quote.minimum = route.minimum;
    // The host formats the minimum as "<decimal> <output symbol>".
    // Reuse only the exact output from this path, never a ticker lookup.
    const out = "out:" + source + "/out";
    const fact = resolve(out);
    const stop = asStop(fact);
    const chip = record(fact) ? fact.chip : undefined;
    const [amount, ...rest] = route.minimum.split(" ");
    if (
      stop &&
      route.edges.some((e) => e.to === out) &&
      record(chip) &&
      chip.kind === "token" &&
      chip.chain === stop.chain &&
      amount &&
      /^\d+(?:\.\d+)?$/.test(amount) &&
      rest.join(" ") === chip.label
    ) {
      quote.minimumToken = { entity: stop.entity, source: out, amount };
    }
  }
  return quote;
}

/**
 * Parses a flow and checks every reference in it. A flow without quote
 * results stays a concept: it only needs known entities and never gains
 * amounts. `resolve` returns null or undefined for an ID it cannot stand behind.
 */
export function readFlow(body: string, resolve: Resolve): ReadFlow {
  const parsed = parseFlow(body);
  if (!parsed.ok) return parsed;
  const { flow } = parsed;

  const refs = [
    ...flow.layers
      .flat()
      .flatMap(({ label }) =>
        label.parts
          ? label.parts.flatMap((part) =>
              typeof part === "string" ? [] : [part.ref],
            )
          : [label.ref],
      ),
    ...flow.edges.map((edge) => edge.label?.ref),
  ].filter((ref): ref is string => ref !== undefined);
  const results = refs.filter((ref) => ref.startsWith("out:"));

  if (refs.some((ref) => !parseAomiReference(ref)))
    return { ok: false, reason: results.length ? "mismatch" : "unknown" };

  if (results.length === 0)
    return refs.every((ref) => resolve(ref) != null)
      ? { ok: true, flow }
      : { ok: false, reason: "unknown" };

  // Optional paths have no counterpart in a quoted, executable route.
  if (flow.edges.some((edge) => edge.dotted))
    return { ok: false, reason: "mismatch" };
  const sources = new Set(results.map((ref) => QUOTE_REF.exec(ref)?.[1]));
  const [source] = sources;
  const quote =
    sources.size === 1 && source ? matchQuote(flow, source, resolve) : null;
  return quote ? { ok: true, flow, quote } : { ok: false, reason: "mismatch" };
}
