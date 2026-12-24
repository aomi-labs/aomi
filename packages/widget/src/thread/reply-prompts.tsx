import { createContext, useContext, useState } from "react";
import { useThread, useThreadRuntime } from "@assistant-ui/react";
import { ArrowRightIcon } from "@/icons/ui-icons";

// Only the latest completed answer may offer a new message. Working notes
// and earlier replies share the Markdown renderer but never get this grant.
export const ReplyPromptsEnabled = createContext(false);
export const ReplySendBlocked = createContext(false);

/** Sends one suggested message, or null while none may be sent. */
export function useReplySend() {
  const enabled = useContext(ReplyPromptsEnabled);
  const sendBlocked = useContext(ReplySendBlocked);
  const thread = useThreadRuntime();
  const blocked = useThread((s) => s.isDisabled || s.isRunning || s.isLoading);
  const [sent, setSent] = useState(false);
  if (!enabled || sendBlocked || blocked || sent) return null;
  return (text: string) => {
    setSent(true);
    thread.append({ role: "user", content: [{ type: "text", text }] });
  };
}

export function ReplyPrompts({ source }: { source: string }) {
  const send = useReplySend();
  if (!send) return null;
  return (
    <div
      className="mt-4 grid max-w-[32rem] gap-2 pb-0.5"
      role="group"
      aria-label="Suggested follow-ups"
    >
      {source.split("\n").map((line) => {
        const [label = "", prompt = label] = line.split("|");
        return (
          <button
            key={line}
            type="button"
            className="group/prompt border-aomi-border bg-aomi-bg hover:border-aomi-accent-strong hover:bg-aomi-accent-subtle focus-visible:outline-aomi-ring rounded-control type-row shadow-lift flex min-h-12 w-full items-center gap-3 border py-2.5 pl-4 pr-3 text-left transition-colors focus-visible:outline-2"
            onClick={() => send(prompt)}
          >
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {label}
              {prompt !== label && (
                <span className="type-meta text-aomi-muted mt-0.5 block font-normal">
                  {prompt}
                </span>
              )}
            </span>
            <span
              aria-hidden="true"
              className="bg-aomi-accent-subtle text-aomi-accent-strong group-hover/prompt:bg-aomi-accent-strong group-hover/prompt:text-aomi-bg grid size-7 shrink-0 place-items-center rounded-full transition-colors"
            >
              <ArrowRightIcon className="size-3.5" />
            </span>
          </button>
        );
      })}
    </div>
  );
}
