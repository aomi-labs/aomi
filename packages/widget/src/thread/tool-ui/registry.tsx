"use client";

import type { ToolCallMessagePart } from "@assistant-ui/react";
import type { FC } from "react";
import {
  normalizeArtifactKind,
  SandboxedArtifactCard,
  type ArtifactPayload,
} from "./artifact-frame";
import {
  ApprovalsDataTable,
  EvmTokenHoldingsTable,
  parseApprovalsList,
  parseEvmHoldings,
  parseSvmHoldings,
  parseTransactionsList,
  SvmTokenHoldingsTable,
  TransactionsDataTable,
} from "./data-table";
import { ElicitationFormCard, parseElicitInput } from "./elicitation-form";
import { AomiJsonRender, parsePresentUi } from "./json-render";
import { OptionListCard, parseAskOptions } from "./option-list";
import { parsePresentPlan, PlanCard } from "./plan-card";
import {
  asRecord,
  asString,
  parseToolResultRecord,
  parseToolPayload,
  type ParseResult,
  type PromotedToolPart,
  type ToolUiEntry,
} from "./types";

function parseRenderArtifact(
  part: ToolCallMessagePart,
): ParseResult<ArtifactPayload> {
  const source = parseToolPayload(part);
  if (!source) return { success: false };
  const kind = normalizeArtifactKind(
    asString(source.kind) ?? asString(source.language),
  );
  const content = asString(source.content) ?? asString(source.code);
  if (!kind || !content || !content.trim()) return { success: false };
  return {
    success: true,
    data: {
      kind,
      content,
      title: asString(source.title),
    },
  };
}

function entry<T>(spec: ToolUiEntry<T>): ToolUiEntry<unknown> {
  return spec as ToolUiEntry<unknown>;
}

const approvals = entry({
  tier: "1b-read",
  parse: parseApprovalsList,
  Component: ApprovalsDataTable,
});

// Signing stays with commitController and TransactionReview.
const TOOL_UI_REGISTRY: Record<string, ToolUiEntry> = {
  ask_user: entry({
    tier: "1b-hitl",
    parse: parseElicitInput,
    Component: ({ part, data }) => {
      const field = data.fields[0];
      if (
        data.fields.length === 1 &&
        field.options &&
        (field.field_type === "select" || field.field_type === "multi_select")
      ) {
        return (
          <OptionListCard
            part={part}
            data={{
              ...data,
              prompt: data.title,
              fieldName: field.name,
              options: field.options,
              multiSelect: field.field_type === "multi_select",
            }}
          />
        );
      }
      return <ElicitationFormCard part={part} data={data} />;
    },
  }),
  ask_options: entry({
    tier: "1b-hitl",
    parse: parseAskOptions,
    Component: OptionListCard,
  }),
  elicit_input: entry({
    tier: "1b-hitl",
    parse: parseElicitInput,
    Component: ElicitationFormCard,
  }),
  evm_get_token_holdings: entry({
    tier: "1b-read",
    parse: parseEvmHoldings,
    Component: EvmTokenHoldingsTable,
  }),
  svm_get_token_holdings: entry({
    tier: "1b-read",
    parse: parseSvmHoldings,
    Component: SvmTokenHoldingsTable,
  }),
  list_transactions: entry({
    tier: "1b-read",
    parse: parseTransactionsList,
    Component: TransactionsDataTable,
  }),
  review_approvals: approvals,
  evm_get_token_approvals: approvals,
  get_token_approvals: approvals,
  present_plan: entry({
    tier: "1b-read",
    parse: parsePresentPlan,
    Component: PlanCard,
  }),
  present_ui: entry({
    tier: "2-json-render",
    parse: parsePresentUi,
    Component: AomiJsonRender,
  }),
  render_artifact: entry<ArtifactPayload>({
    tier: "3-artifact",
    parse: parseRenderArtifact,
    Component: ({ data }) => <SandboxedArtifactCard {...data} />,
  }),
};

/**
 * Resolve any tool call parts in a turn that have a registered, schema-valid
 * inline UI renderer. Malformed or errored payloads return null and remain
 * quietly inside `WorkingTrace`.
 */
export function resolvePromotedToolParts(
  parts: readonly ToolCallMessagePart[],
): PromotedToolPart[] {
  const promoted: PromotedToolPart[] = [];
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    let name = part.toolName;
    let payload = part;
    if (name === "display") {
      // Only promote validated output. Incomplete arguments may still be streaming.
      const result = parseToolResultRecord(part);
      if (result?.status !== "rendered") continue;
      if (result.format === "ui" && asRecord(result.spec)) {
        name = "present_ui";
        payload = {
          ...part,
          result: { ...asRecord(result.spec), title: result.title },
        };
      } else if (result.format === "artifact") {
        name = "render_artifact";
      } else continue;
    }
    if (!Object.hasOwn(TOOL_UI_REGISTRY, name)) continue;
    const spec = TOOL_UI_REGISTRY[name];
    let parsed: ParseResult<unknown>;
    try {
      parsed = spec.parse(payload);
    } catch {
      continue;
    }
    if (!parsed.success) continue;
    promoted.push({
      key: `tool-ui:${part.toolCallId || index}`,
      tier: spec.tier,
      part,
      data: parsed.data,
      Component: spec.Component,
    });
  }
  return promoted;
}

export const PromotedToolParts: FC<{ parts: readonly PromotedToolPart[] }> = ({
  parts,
}) => {
  if (parts.length === 0) return null;
  return (
    <div className="aui-promoted-tools mt-2 flex flex-col gap-2">
      {parts.map(({ key, Component, part, data }) => (
        <Component key={key} part={part} data={data} />
      ))}
    </div>
  );
};
