"use client";

import { cn } from "@/lib/cn";
import type { UserInputOption } from "@aomi-labs/client";
import {
  parseOptions,
  userInputIds,
  useUserInput,
  type CallIds,
  type InputProps,
} from "./use-user-input";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { type FC, useState } from "react";
import {
  CaretRightIcon,
  CheckCircleIcon,
  CheckIcon,
  CircleNotchIcon,
  ListChecksIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import {
  asRecord,
  asString,
  parseToolPayload,
  type ParseResult,
} from "./types";

export type OptionListData = CallIds & {
  prompt: string;
  multiSelect: boolean;
  options: UserInputOption[];
};

export function parseAskOptions(
  part: ToolCallMessagePart,
): ParseResult<OptionListData> {
  const source = parseToolPayload(part);
  if (!source) return { success: false };
  const prompt = asString(source.prompt)?.trim();
  const options = parseOptions(source.options);
  if (!prompt || !options.length) return { success: false };

  return {
    success: true,
    data: {
      ...userInputIds(part.toolCallId, source.call_id),
      prompt,
      multiSelect: source.multi_select === true,
      options,
    },
  };
}

function selectedIdsFromResult(value: unknown): string[] {
  const inner = asRecord(value)?.selected ?? value;
  if (typeof inner === "string") return [inner];
  if (Array.isArray(inner)) {
    return inner.filter((item): item is string => typeof item === "string");
  }
  return [];
}

export type OptionListCardProps = InputProps<
  OptionListData,
  { selected: string | string[] }
>;

export const OptionListCard: FC<OptionListCardProps> = (props) => {
  const { data } = props;
  const { busy, error, canSubmit, canCancel, receipt, respond } =
    useUserInput(props);
  const [selected, setSelected] = useState<string[]>([]);

  const toggleMulti = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  if (receipt) {
    const labels =
      receipt.kind === "completed"
        ? selectedIdsFromResult(receipt.value).map(
            (id) => data.options.find((opt) => opt.id === id)?.label ?? id,
          )
        : [];
    return (
      <div
        data-tier="1b-hitl"
        data-tool-ui="ask_options"
        data-receipt-state={receipt.kind}
        className="aui-option-list-receipt rounded-card border-aomi-border bg-aomi-raised/60 my-2 flex items-center justify-between gap-3 border px-3.5 py-2.5"
      >
        <div className="flex min-w-0 items-center gap-2">
          {receipt.kind === "completed" ? (
            <CheckCircleIcon className="text-aomi-success size-4 shrink-0" />
          ) : (
            <XCircleIcon className="text-aomi-muted size-4 shrink-0" />
          )}
          <span className="text-aomi-muted type-meta truncate">
            {data.prompt}
          </span>
        </div>
        <span className="text-aomi-fg type-meta shrink-0 font-medium">
          {receipt.kind === "completed"
            ? labels.join(", ") || "Selected"
            : receipt.reason}
        </span>
      </div>
    );
  }

  return (
    <div
      data-tier="1b-hitl"
      data-tool-ui="ask_options"
      data-action-bound={canSubmit || canCancel ? "true" : "false"}
      className="aui-option-list rounded-card border-aomi-border bg-aomi-surface my-2 overflow-hidden border"
    >
      <div className="border-aomi-border bg-aomi-raised flex items-center gap-2 border-b px-3.5 py-2.5">
        <ListChecksIcon className="text-aomi-muted size-4 shrink-0" />
        <p className="text-aomi-fg type-row font-medium">{data.prompt}</p>
      </div>

      <div className="flex flex-col gap-2 p-3">
        {data.options.map((option) => {
          const isPicked = selected.includes(option.id);
          return (
            <button
              key={option.id}
              type="button"
              disabled={busy || !canSubmit}
              aria-pressed={data.multiSelect ? isPicked : undefined}
              onClick={() => {
                if (busy || !canSubmit) return;
                if (data.multiSelect) {
                  toggleMulti(option.id);
                } else {
                  setSelected([option.id]);
                  void respond({ selected: option.id });
                }
              }}
              className={cn(
                "rounded-control flex w-full items-center justify-between gap-3 border px-3 py-2.5 text-left transition-colors disabled:opacity-60",
                isPicked
                  ? "border-aomi-fg bg-aomi-raised"
                  : "border-aomi-border bg-aomi-surface hover:border-aomi-fg/40 hover:bg-aomi-raised/60",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-aomi-fg type-row font-medium">
                    {option.label}
                  </span>
                  {option.badge ? (
                    <span className="border-aomi-border bg-aomi-raised text-aomi-muted rounded-full border px-2 py-0.5 text-[10px] font-medium">
                      {option.badge}
                    </span>
                  ) : null}
                </div>
                {option.description ? (
                  <p className="text-aomi-muted type-meta mt-0.5">
                    {option.description}
                  </p>
                ) : null}
              </div>

              <span className="text-aomi-muted shrink-0">
                {busy && isPicked ? (
                  <CircleNotchIcon className="size-4 animate-spin" />
                ) : data.multiSelect ? (
                  <span
                    className={cn(
                      "flex size-4 items-center justify-center rounded border",
                      isPicked
                        ? "border-aomi-fg bg-aomi-fg text-aomi-bg"
                        : "border-aomi-border",
                    )}
                  >
                    {isPicked ? <CheckIcon className="size-3" /> : null}
                  </span>
                ) : (
                  <CaretRightIcon className="size-4" />
                )}
              </span>
            </button>
          );
        })}

        {error ? (
          <p role="alert" className="text-aomi-danger type-meta">
            {error}
          </p>
        ) : null}

        <div className="mt-1 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={busy || !canCancel}
            onClick={() => void respond()}
            className="text-aomi-muted type-meta hover:text-aomi-fg transition-colors disabled:opacity-50"
          >
            Dismiss
          </button>
          {data.multiSelect ? (
            <AomiButton
              size="sm"
              disabled={busy || !canSubmit || selected.length === 0}
              onClick={() => void respond({ selected })}
            >
              {busy ? "Submitting…" : `Continue (${selected.length})`}
            </AomiButton>
          ) : null}
        </div>
      </div>
    </div>
  );
};
