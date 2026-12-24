"use client";

import type { ToolCallMessagePartComponent } from "@assistant-ui/react";
import { CaretDownIcon, CaretUpIcon, CheckIcon } from "@/icons/ui-icons";
import { useChatViewFlag } from "@aomi-labs/react";
import { AomiButton } from "@/ui/aomi/button";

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
    <div className="aui-tool-fallback-root rounded-card mb-4 flex w-full flex-col gap-3 overflow-hidden border py-3">
      <div className="aui-tool-fallback-header flex items-center gap-2 px-4">
        <CheckIcon className="aui-tool-fallback-icon size-4" />
        <p className="aui-tool-fallback-title flex-grow">
          Used tool: <b>{toolName}</b>
        </p>
        <AomiButton
          size="icon-sm"
          aria-label={isCollapsed ? "Show" : "Hide"}
          onClick={() => setIsCollapsed(!isCollapsed)}
        >
          {isCollapsed ? <CaretUpIcon /> : <CaretDownIcon />}
        </AomiButton>
      </div>
      {!isCollapsed && (
        <div className="aui-tool-fallback-content bg-muted flex flex-col gap-2 border-t pt-2">
          <div className="aui-tool-fallback-args-root px-4">
            <pre className="aui-tool-fallback-args-value whitespace-pre-wrap">
              {argsText}
            </pre>
          </div>
          {result !== undefined && (
            <div className="aui-tool-fallback-result-root border-t border-dashed px-4 pt-2">
              <p className="aui-tool-fallback-result-header font-semibold">
                Result:
              </p>
              <pre className="aui-tool-fallback-result-content type-meta whitespace-pre-wrap">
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
