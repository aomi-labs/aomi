"use client";

import type { ToolCallMessagePartComponent } from "@assistant-ui/react";
import { CaretDownIcon, CaretUpIcon, CheckIcon } from "@/icons/ui-icons";
import { useChatViewFlag } from "@aomi-labs/react";
import { Button } from "@/ui/button";

export const ToolFallback: ToolCallMessagePartComponent = ({
  toolCallId,
  toolName,
  argsText,
  result,
}) => {
  const [isCollapsed, setIsCollapsed] = useChatViewFlag(
    `tool:${toolCallId}`,
    true,
  );
  return (
    <div className="aui-tool-fallback-root bg-aomi-raised type-row mb-4 flex w-full flex-col gap-3 overflow-hidden rounded-card border py-3">
      <div className="aui-tool-fallback-header flex items-center gap-2 px-4">
        <CheckIcon className="aui-tool-fallback-icon text-aomi-accent size-4" />
        <p className="aui-tool-fallback-title flex-grow">
          Used tool: <b>{toolName}</b>
        </p>
        <Button
          variant="ghost"
          size="icon"
          className="rounded-full"
          onClick={() => setIsCollapsed(!isCollapsed)}
        >
          {isCollapsed ? <CaretUpIcon /> : <CaretDownIcon />}
        </Button>
      </div>
      {!isCollapsed && (
        <div className="aui-tool-fallback-content bg-aomi-well flex flex-col gap-2 border-t pt-2">
          <div className="aui-tool-fallback-args-root px-4">
            <pre className="aui-tool-fallback-args-value font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">
              {argsText}
            </pre>
          </div>
          {result !== undefined && (
            <div className="aui-tool-fallback-result-root border-t border-dashed px-4 pt-2">
              <p className="aui-tool-fallback-result-header font-semibold">
                Result:
              </p>
              <pre className="aui-tool-fallback-result-content font-mono whitespace-pre-wrap [overflow-wrap:anywhere] type-meta">
                {typeof result === "string"
                  ? result
                  : JSON.stringify(result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
