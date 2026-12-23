"use client";

import { Fragment, type ReactNode, useMemo, useRef } from "react";

import { cn } from "@/lib/cn";

import { useIsomorphicLayoutEffect } from "../trace-motion";
import { StaticLabel } from "../reference-preview/card";
import { layoutFlow } from "./layout";
import type { Flow, FlowEdge, FlowNode } from "@aomi-labs/client/trace";
import {
  type FlowQuote,
  type QuoteStop,
  type FlowResolve as Resolve,
  readFlow,
} from "@aomi-labs/client/trace";

export { parseFlow } from "@aomi-labs/client/trace";
export type {
  Flow,
  FlowEdge,
  FlowLabel,
  FlowNode,
} from "@aomi-labs/client/trace";
export { readFlow } from "@aomi-labs/client/trace";
export type {
  QuoteRoute,
  QuoteStop,
  ReadFlow,
  FlowResolve as Resolve,
} from "@aomi-labs/client/trace";

export type ReplyFlowProps = {
  /** The fence content, without the fence or its language. */
  body: string;
  /** The inline mark and name for an entity ID. */
  label: (id: string, source?: string) => ReactNode;
  /** The authorized value behind an ID. Null or undefined when there is none. */
  resolve: Resolve;
  fallback?: ReactNode;
};

type Label = ReplyFlowProps["label"];

/**
 * Show the fallback for invalid syntax, unknown entities or a route
 * that disagrees with its quote.
 */
export function ReplyFlow({
  body,
  label,
  resolve,
  fallback = null,
}: ReplyFlowProps) {
  const read = useMemo(() => readFlow(body, resolve), [body, resolve]);
  if (!read.ok) return fallback;
  return <FlowFigure flow={read.flow} quote={read.quote} label={label} />;
}

/** Group exact decimals and identify abbreviated amounts explicitly. */
export function grouped(amount: string) {
  if (!/^\d+(\.\d+)?$/.test(amount)) return amount;
  // Keep the full quote in the accessible label and tooltip. Pool amounts
  // often have eighteen decimal places, wider than the entire stop.
  if (amount.length > 10 && Number(amount) > 0) {
    const n = Number(amount);
    const compact =
      n < 0.00001 || n >= 1e8
        ? n.toExponential(3)
        : n.toLocaleString("en-US", { maximumSignificantDigits: 6 });
    return "≈" + compact;
  }
  const [whole = "", fraction] = amount.split(".");
  const spaced = whole.replace(/\B(?=(\d{3})+$)/g, ",");
  return fraction ? `${spaced}.${fraction}` : spaced;
}

function FlowFigure({
  flow,
  quote,
  label,
}: {
  flow: Flow;
  quote?: FlowQuote;
  label: Label;
}) {
  const root = useRef<HTMLDivElement>(null);
  useIsomorphicLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const draw = () => layoutFlow(el, flow);
    draw();
    if (typeof ResizeObserver === "undefined") return;
    // Boxes and labels too: an icon that loads late changes their size.
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    if (el.parentElement) observer.observe(el.parentElement);
    el.querySelectorAll("[data-flow-node], [data-flow-edge]").forEach((part) =>
      observer.observe(part),
    );
    return () => observer.disconnect();
  }, [flow]);

  const name = (node: FlowNode) => {
    const stop = quote?.stops.get(node.name);
    if (stop) return label(stop.entity, node.label.ref);
    const { parts, ref, text } = node.label;
    if (!parts) return ref ? label(ref) : text;
    // Keep an asset and its network together, even in a narrow branch.
    const [, , connector, network, suffix] = parts;
    const onChain =
      typeof connector === "string" &&
      connector.trim() === "on" &&
      network &&
      typeof network !== "string" &&
      network.ref.startsWith("chain:") &&
      !suffix;
    return (
      <span>
        {(onChain ? parts.slice(0, 2) : parts).map((part, i) =>
          typeof part === "string" ? (
            part
          ) : (
            <Fragment key={i}>{label(part.ref)}</Fragment>
          ),
        )}
        {onChain && (
          <span className="type-label text-aomi-muted mt-1 block font-normal">
            {" on "}
            {label(network.ref)}
          </span>
        )}
      </span>
    );
  };
  const names = new Map(
    flow.layers.flat().map((node) => [node.name, name(node)]),
  );
  // Edges that share a gap alternate between two tones.
  const lane = (edge: FlowEdge, index: number) =>
    flow.edges.slice(0, index).filter((other) => other.step === edge.step)
      .length;

  return (
    <figure
      aria-label={quote ? "Quoted route" : "Illustrative flow"}
      className="aui-reply-flow my-3"
    >
      <div className="max-w-full overflow-x-auto">
        <div
          ref={root}
          className="group/flow relative flex items-center justify-between py-2 data-[vertical]:flex-col data-[vertical]:items-stretch"
        >
          {flow.layers.map((layer, step) => (
            <Fragment key={step}>
              {step > 0 && (
                <div data-flow-gap="" className="flex-1 self-stretch">
                  {flow.edges.map(
                    (edge, index) =>
                      edge.step === step - 1 && (
                        <EdgeTag
                          key={index}
                          index={index}
                          edge={edge}
                          from={names.get(edge.from)}
                          to={names.get(edge.to)}
                          label={label}
                        />
                      ),
                  )}
                </div>
              )}
              <div
                data-flow-layer=""
                className="flex flex-none flex-col items-center gap-6 group-data-[vertical]/flow:flex-row group-data-[vertical]/flow:justify-around group-data-[vertical]/flow:gap-2"
              >
                {layer.map((node) => (
                  <NodeBox
                    key={node.name}
                    node={node}
                    name={names.get(node.name)}
                    stop={quote?.stops.get(node.name)}
                    peers={layer.length}
                    label={label}
                  />
                ))}
              </div>
            </Fragment>
          ))}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 size-full overflow-visible fill-none opacity-0 group-data-[ready]/flow:opacity-100"
          >
            {flow.edges.map((edge, index) => (
              <g
                key={index}
                className={
                  lane(edge, index) % 2
                    ? "text-aomi-accent-strong"
                    : "text-aomi-accent"
                }
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path
                  data-flow-path={index}
                  strokeDasharray={edge.dotted ? "3 5" : undefined}
                />
                <path data-flow-tip={index} />
              </g>
            ))}
          </svg>
        </div>
      </div>
      {quote ? (
        quote.minimum && (
          <figcaption className="border-aomi-border type-meta text-aomi-muted mt-2 flex items-baseline justify-between gap-3 border-t pt-3">
            <span>Quoted minimum</span>
            <span className="text-aomi-accent text-right font-mono font-medium [overflow-wrap:anywhere]">
              {quote.minimumToken ? (
                <>
                  {quote.minimumToken.amount}{" "}
                  {label(quote.minimumToken.entity, quote.minimumToken.source)}
                </>
              ) : (
                quote.minimum
              )}
            </span>
          </figcaption>
        )
      ) : (
        <figcaption className="type-label text-aomi-muted mt-1 font-normal">
          Illustrative flow
        </figcaption>
      )}
    </figure>
  );
}

function NodeBox({
  node,
  name,
  stop,
  peers,
  label,
}: {
  node: FlowNode;
  name: ReactNode;
  stop?: QuoteStop;
  peers: number;
  label: Label;
}) {
  // Stacked with room to spare, a quoted stop puts its amount beside its name.
  const beside = stop !== undefined && peers === 1;
  const caption = stop ? label(stop.chain) : node.label.note;
  return (
    <div
      data-flow-node={node.name}
      className={cn(
        "rounded-card border-aomi-border bg-aomi-raised type-row relative z-10 grid max-w-[10rem] min-w-[6.5rem] content-center justify-center justify-items-center gap-1.5 border px-3 py-3 text-center [overflow-wrap:anywhere]",
        "group-data-[vertical]/flow:max-w-[13.5rem] group-data-[vertical]/flow:min-w-0 group-data-[vertical]/flow:flex-1",
        peers >= 3 && !stop && "group-data-[vertical]/flow:px-1",
        beside &&
          "group-data-[vertical]/flow:grid-cols-[auto_auto] group-data-[vertical]/flow:items-center group-data-[vertical]/flow:gap-x-3",
      )}
    >
      <span className="flex items-center justify-center gap-1.5">{name}</span>
      {stop && (
        <span
          title={stop.amount}
          aria-label={stop.amount}
          className="type-title group-data-[vertical]/flow:type-section-page font-medium whitespace-nowrap tabular-nums"
        >
          <span className="font-mono">{grouped(stop.amount)}</span>
        </span>
      )}
      {caption && (
        <span
          className={cn(
            "type-label text-aomi-muted flex items-center justify-center gap-1 font-normal",
            beside && "group-data-[vertical]/flow:col-span-2",
          )}
        >
          {caption}
        </span>
      )}
    </div>
  );
}

function EdgeTag({
  index,
  edge,
  from,
  to,
  label,
}: {
  index: number;
  edge: FlowEdge;
  from: ReactNode;
  to: ReactNode;
  label: Label;
}) {
  const mark = edge.label;
  return (
    <span
      data-flow-edge={index}
      className={
        mark
          ? cn(
              "bg-aomi-bg absolute z-10 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap opacity-0 group-data-[ready]/flow:opacity-100",
              mark.ref
                ? "border-aomi-border type-meta rounded-full border px-2 py-1.5 font-medium"
                : "rounded-chip type-label text-aomi-muted px-1.5 py-1",
            )
          : "sr-only"
      }
    >
      {/* The arrow is drawn, so say where it runs. */}
      <span className="sr-only">
        <StaticLabel.Provider value={true}>
          {edge.dotted ? "Dotted arrow from " : "From "}
          {from} to {to}
        </StaticLabel.Provider>
        {mark ? ": " : ""}
      </span>
      {mark?.ref ? label(mark.ref) : mark?.text}
      {mark?.note && (
        <span className="text-aomi-muted font-mono">{mark.note}</span>
      )}
    </span>
  );
}
