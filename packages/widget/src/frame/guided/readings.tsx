import {
  evidenceAt,
  guidedFacts,
  guidedVisual,
  type GuidedBlock,
} from "../guided-evidence";
import { useNamed } from "./names";
import { formatReading, formatTime, type Reading as Evidence } from "./series";
import { plainSource, plainTitle } from "./words";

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
      {plainTitle(value)} · {formatReading(value)}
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
  const named = useNamed([...rows, ...rest]);
  if (!named.length) return null;
  return (
    <details
      className="aui-guided-details type-meta max-w-full"
      data-relation={visual?.relation}
      data-event={visual?.event}
    >
      <summary>View readings</summary>
      {visual?.caption && <p>{visual.caption}</p>}
      <ul className="flex max-h-40 flex-col gap-3 overflow-auto [overflow-wrap:anywhere]">
        {named.map(({ role, value }, index) => (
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
