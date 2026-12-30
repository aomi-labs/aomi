import { createContext, useContext, useState } from "react";
import { useThread, useThreadRuntime } from "@assistant-ui/react";
import { ArrowUpRightIcon } from "@/icons/ui-icons";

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
  return (text: string, mode?: "onboardingContinue") => {
    setSent(true);
    thread.append({
      role: "user",
      content: [{ type: "text", text }],
      ...(mode === "onboardingContinue" && {
        runConfig: { custom: { aomiOnboardingContinue: true } },
      }),
    });
  };
}

/** The message brings an amount the label leaves out, or isn't what the label
 * says. One that only spells the label out stays in the tooltip. */
function saysMore(label: string, prompt: string) {
  const words = (text: string) =>
    text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  const amounts = (text: string) => text.match(/\b\d[\d.,]*/g) ?? [];
  const said = new Set(words(prompt));
  const known = new Set(amounts(label));
  return (
    words(label).some((word) => !said.has(word)) ||
    amounts(prompt).some((amount) => !known.has(amount))
  );
}

export function ReplyPrompts({ source }: { source: string }) {
  const send = useReplySend();
  if (!send) return null;
  return (
    <div
      className="mt-3 flex flex-col items-start pb-0.5"
      role="group"
      aria-label="Suggested follow-ups"
    >
      {source.split("\n").map((line) => {
        const [label = "", prompt = label] = line.split("|");
        return (
          <button
            key={line}
            type="button"
            title={prompt === label ? undefined : prompt}
            className="group/prompt rounded-check hover:bg-aomi-hover focus-visible:outline-aomi-ring type-row -mx-1.5 flex min-h-8 max-w-full items-start gap-2 px-1.5 py-1.5 text-left font-normal transition-colors focus-visible:outline-2 max-sm:min-h-10 max-sm:py-2.5"
            onClick={() => send(prompt)}
          >
            <ArrowUpRightIcon
              aria-hidden
              className="text-aomi-muted group-hover/prompt:text-aomi-fg mt-[3px] size-3.5 shrink-0 transition-colors"
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {label}
              {prompt !== label && saysMore(label, prompt) && (
                <span className="type-meta text-aomi-muted block">
                  {prompt}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
