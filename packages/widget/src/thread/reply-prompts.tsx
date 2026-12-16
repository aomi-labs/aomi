import { createContext, useContext, useState } from "react";
import { useThread, useThreadRuntime } from "@assistant-ui/react";
import { ArrowRightIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";

// Only the latest completed answer may offer a new message. Working notes
// and earlier replies share the Markdown renderer but never get this grant.
export const ReplyPromptsEnabled = createContext(false);
export const ReplySendBlocked = createContext(false);

export function ReplyPrompts({ source }: { source: string }) {
  const enabled = useContext(ReplyPromptsEnabled);
  const sendBlocked = useContext(ReplySendBlocked);
  const thread = useThreadRuntime();
  const blocked = useThread((s) => s.isDisabled || s.isRunning || s.isLoading);
  const [sent, setSent] = useState(false);
  if (!enabled || sendBlocked || blocked || sent) return null;
  return (
    <div
      className="mt-3 flex flex-wrap gap-2"
      role="group"
      aria-label="Suggested follow-ups"
    >
      {source.split("\n").map((line) => {
        const [label = "", prompt = label] = line.split("|");
        return (
          <AomiButton
            key={line}
            className={
              prompt === label
                ? "h-auto min-h-8 max-w-full whitespace-normal py-1.5 text-left"
                : "rounded-control h-auto max-w-full whitespace-normal py-2 text-left"
            }
            onClick={() => {
              setSent(true);
              thread.append({
                role: "user",
                content: [{ type: "text", text: prompt }],
              });
            }}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {label}
              {prompt !== label && (
                <span className="type-meta text-aomi-muted block font-normal">
                  {prompt}
                </span>
              )}
            </span>
            <ArrowRightIcon
              aria-hidden="true"
              className="text-aomi-muted size-3.5"
            />
          </AomiButton>
        );
      })}
    </div>
  );
}
