import type { MessageEvent } from "@aomi-labs/client";
import { formatReading, formatTime } from "./guided/series";
import { plainMetric, plainSource, plainSubject } from "./guided/words";

export type GuidedBlock = NonNullable<MessageEvent["onboarding"]>;
type Evidence = NonNullable<GuidedBlock["evidence"]>[string];
type Visual = NonNullable<GuidedBlock["visual"]>;

const pairs = {
  peg: ["current", "target"],
  yield_curve: ["short", "long"],
  rates: ["chosen", "other"],
  loan: ["current", "limit"],
  odds: ["yes", "no"],
  record: ["current", "record"],
};

function roles({ relation, event, refs }: Visual): string[] | undefined {
  switch (relation) {
    case "share":
      return ["part", "whole"];
    case "flow":
      return ["from", "to", "amount"];
    case "range":
      return ["low", "high", "current"];
    case "single":
      return ["value"];
    case "comparison": {
      if (event && Object.hasOwn(pairs, event))
        return pairs[event as keyof typeof pairs];
      const keys = Object.keys(refs).filter(
        (key) => key !== "value" && key !== "estimate",
      );
      if (keys.length === 2) return keys;
    }
  }
}

function evidenceAt(block: GuidedBlock, id: unknown) {
  if (
    !block.evidence ||
    typeof id !== "string" ||
    !Object.hasOwn(block.evidence, id)
  )
    return;
  const row = block.evidence[id];
  if (
    row?.subject &&
    row.metric &&
    row.source &&
    row.unit &&
    row.value &&
    Number.isFinite(Date.parse(row.asOf))
  )
    return row;
}

export function guidedFacts(block: GuidedBlock) {
  const { facts, result } = block;
  const { amountRef, triggerRef } = result?.action ?? {};
  if (
    (amountRef !== undefined && !evidenceAt(block, amountRef)) ||
    (triggerRef !== undefined && !evidenceAt(block, triggerRef)) ||
    !Array.isArray(facts) ||
    facts.length > 2 ||
    ((result?.status === "found" || result?.status === "partial") &&
      facts.length !== 2) ||
    !facts.every(
      (fact) =>
        typeof fact?.text === "string" &&
        fact.text.trim() &&
        [...fact.text].length <= 140 &&
        (!fact.refs ||
          (Array.isArray(fact.refs) &&
            fact.refs.every((id) => evidenceAt(block, id)))),
    )
  )
    return;
  return facts.map((fact) => fact.text);
}

// Resolve roles within this block only. The host owns financial semantics and
// arithmetic. A partial diagram must lose its caption as well as its shape.
export function guidedVisual(block: GuidedBlock) {
  const visual = block.visual;
  if (!visual?.refs) return;
  const { refs, relation, event, caption } = visual;
  const single = (value = evidenceAt(block, refs.value)) =>
    value && value.unit !== "entity"
      ? {
          relation: "single" as const,
          event: undefined,
          caption: undefined,
          rows: [{ role: "value", value }],
        }
      : undefined;
  if (relation === "series") {
    if (!Array.isArray(refs.points)) return single();
    const points = refs.points.map((id) => evidenceAt(block, id));
    if (points.length < 2) return single(points[0]);
    const rows: { role: string; value: Evidence }[] = [];
    let last = -Infinity;
    for (const point of points) {
      if (!point || Date.parse(point.asOf) <= last) return single();
      last = Date.parse(point.asOf);
      rows.push({ role: "point", value: point });
    }
    return { relation, event, caption, rows };
  }
  const required = roles(visual);
  if (!required) return relation === "comparison" ? single() : undefined;
  const rows: { role: string; value: Evidence }[] = [];
  for (const role of required) {
    const value = evidenceAt(block, refs[role]);
    // The latest observation can also be the high or low.
    const endpoint = relation === "range" && role === "current";
    if (!value || (!endpoint && rows.some((row) => row.value === value)))
      return single();
    rows.push({ role, value });
  }
  if (event === "odds" && refs.estimate) {
    const estimate = evidenceAt(block, refs.estimate);
    if (estimate?.basis === "estimate")
      rows.push({ role: "estimate", value: estimate });
  }
  return { relation, event, caption, rows };
}

/** The roles that read as words. Two rates have names of their own. */
const ROLES: Record<string, string> = {
  low: "Low",
  high: "High",
  current: "Now",
  target: "Target",
  limit: "Limit",
  record: "Record",
  yes: "Yes",
  no: "No",
  estimate: "Estimate",
};
/** Readings that nobody measured say so. */
const BASES: Partial<Record<Evidence["basis"], string>> = {
  estimate: "estimate",
  user: "from you",
  example: "example",
};

function Reading({ role, value }: { role: string; value: Evidence }) {
  const name = Object.hasOwn(ROLES, role) && ROLES[role];
  const basis = role !== "estimate" && BASES[value.basis];
  return (
    <>
      {name && <strong>{name} · </strong>}
      {plainSubject(value)} · {plainMetric(value.metric)} ·{" "}
      {formatReading(value)}
      {value.window && (
        <small className="block">
          {value.window.map(formatTime).join(" – ")}
        </small>
      )}
      <small className="block">
        {basis && `${basis} · `}
        {plainSource(value)} ·{" "}
        <time dateTime={value.asOf}>{formatTime(value.asOf)}</time>
      </small>
    </>
  );
}

// A presentation slot shared by pending questions, their history and results.
// Render the readings even when no specialised illustration is available.
export function GuidedEvidence({ block }: { block: GuidedBlock }) {
  const visual = guidedVisual(block);
  const rows = visual?.rows ?? [];
  const shown = new Set(rows.map(({ value }) => value));
  const rest = Object.keys(block.evidence ?? {}).flatMap((id) => {
    const value = evidenceAt(block, id);
    return value && !shown.has(value) ? [{ role: "value", value }] : [];
  });
  if (!rows.length && !rest.length) return null;
  return (
    <details
      className="aui-guided-details type-meta max-w-full"
      data-relation={visual?.relation}
      data-event={visual?.event}
    >
      <summary>View readings</summary>
      {visual?.caption && <p>{visual.caption}</p>}
      <ul className="flex max-h-40 flex-col gap-3 overflow-auto [overflow-wrap:anywhere]">
        {[...rows, ...rest].map(({ role, value }, index) => (
          <li key={index} data-role={role}>
            <Reading role={role} value={value} />
          </li>
        ))}
      </ul>
    </details>
  );
}

export function QuestionContext({ block }: { block?: GuidedBlock | null }) {
  if (!block || block.result) return null;
  return (
    <>
      {guidedFacts(block)?.map((text, index) => (
        <p key={index}>{text}</p>
      ))}
      <GuidedEvidence block={block} />
    </>
  );
}
