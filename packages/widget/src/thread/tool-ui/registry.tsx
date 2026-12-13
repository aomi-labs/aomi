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
  asString,
  parseToolArgsRecord,
  parseToolResultRecord,
  type ParseResult,
  type PromotedToolPart,
  type ToolUiEntry,
  type ToolUiRendererProps,
} from "./types";

function parseRenderArtifact(
  part: ToolCallMessagePart,
): ParseResult<ArtifactPayload> {
  if (part.isError) return { success: false };
  // Prefer the tool result, falling back to tool args when a stateless tool
  // echoes or accepts { kind, content, title } directly in args.
  const source = parseToolResultRecord(part) ?? parseToolArgsRecord(part);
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

const ArtifactToolRenderer: FC<ToolUiRendererProps<ArtifactPayload>> = ({
  data,
}) => (
  <SandboxedArtifactCard
    kind={data.kind}
    content={data.content}
    title={data.title}
  />
);

function entry<T>(spec: ToolUiEntry<T>): ToolUiEntry<unknown> {
  return spec as ToolUiEntry<unknown>;
}

/**
 * Central Phase-1 inline Tool UI registry.
 *
 * Tier 1A (wallet commits / signing) is intentionally absent here — it is
 * enforced by `commitController` + `TransactionReview`, never by tool UI.
 */
export const TOOL_UI_REGISTRY: Readonly<Record<string, ToolUiEntry<unknown>>> =
  {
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
    review_approvals: entry({
      tier: "1b-read",
      parse: parseApprovalsList,
      Component: ApprovalsDataTable,
    }),
    evm_get_token_approvals: entry({
      tier: "1b-read",
      parse: parseApprovalsList,
      Component: ApprovalsDataTable,
    }),
    get_token_approvals: entry({
      tier: "1b-read",
      parse: parseApprovalsList,
      Component: ApprovalsDataTable,
    }),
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
    render_artifact: entry({
      tier: "3-artifact",
      parse: parseRenderArtifact,
      Component: ArtifactToolRenderer,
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
    if (!Object.hasOwn(TOOL_UI_REGISTRY, part.toolName)) continue;
    const spec = TOOL_UI_REGISTRY[part.toolName];
    let parsed: ParseResult<unknown>;
    try {
      parsed = spec.parse(part);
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
