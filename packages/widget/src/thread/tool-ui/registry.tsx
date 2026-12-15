import { ScheduledCard } from "@/scheduled/cards";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { Fragment, type ReactElement } from "react";
import { normalizeArtifactKind, SandboxedArtifactCard } from "./artifact-frame";
import { parseTable, ToolDataTable } from "./data-table";
import { UserInputCard } from "./elicitation-form";
import { displayUi } from "./json-render";
import { planCard } from "./plan-card";
import { asRecord, asString, parseToolResultRecord } from "./types";

function inlineResult(part: ToolCallMessagePart, turnId?: string) {
  if (part.isError) return null;
  switch (part.toolName) {
    case "schedule_cron":
    case "spawn_thread":
    case "wake_on_condition": {
      const result = parseToolResultRecord(part);
      return result?.cron_job_id && result.intent ? (
        <ScheduledCard result={result} />
      ) : null;
    }
    case "ask_user":
    case "ask_options":
    case "elicit_input":
      return <UserInputCard part={part} turnId={turnId} />;
    case "display":
    case "present_ui":
    case "present_plan":
    case "render_artifact": {
      const result = parseToolResultRecord(part);
      if (part.toolName === "display" && result?.status !== "rendered")
        return null;
      // Older presentation calls sometimes saved the payload only in args.
      const source =
        result ?? (part.result == null ? asRecord(part.args) : null);
      if (!source) return null;
      const title = asString(source.title);
      if (part.toolName === "present_plan") return planCard(source);
      const legacy = part.toolName === "present_ui";
      if (legacy || source.format === "ui") {
        const spec = legacy ? source : asRecord(source.spec);
        const summary = asString(source.summary_markdown);
        return displayUi(spec, title) ?? (summary ? <p>{summary}</p> : null);
      }
      if (part.toolName !== "render_artifact" && source.format !== "artifact")
        return null;
      const kind = normalizeArtifactKind(
        asString(source.language ?? source.kind),
      );
      const content = asString(source.content ?? source.code);
      return kind && content?.trim() ? (
        <SandboxedArtifactCard kind={kind} title={title} content={content} />
      ) : null;
    }
    default: {
      const data = parseTable(part);
      return data ? <ToolDataTable data={data} /> : null;
    }
  }
}

export function resolvePromotedToolParts(
  parts: readonly ToolCallMessagePart[],
  turnId?: string,
) {
  const cards: ReactElement[] = [];
  for (const part of parts) {
    const card = inlineResult(part, turnId);
    if (card) cards.push(<Fragment key={part.toolCallId}>{card}</Fragment>);
  }
  return cards;
}

export function PromotedToolParts({
  parts,
}: {
  parts: readonly ReactElement[];
}) {
  return parts.length ? (
    <div className="aui-promoted-tools mt-2 flex flex-col gap-2">{parts}</div>
  ) : null;
}
