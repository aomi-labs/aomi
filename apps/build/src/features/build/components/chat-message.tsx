import { cn } from "@aomi-labs/widget";
import { SquareIcon } from "@aomi-labs/widget/icons";

import { MarkdownContent } from "@/features/build/components/markdown-content";

export type ChatMessageProps = {
  role: "user" | "assistant" | "system";
  content: string;
  isStreaming?: boolean;
  onStop?: () => void;
  timestamp?: string;
  model?: string;
};

/**
 * Thread rendering — product language only (You / Aomi).
 * Dense stack: tight padding so messages don't float in voids.
 */
export function ChatMessage({
  role,
  content,
  isStreaming,
  onStop,
  timestamp,
  model,
}: ChatMessageProps) {
  if (role === "system") {
    return (
      <div className="mx-auto max-w-3xl px-1 py-1.5">
        <div className="border-aomi-border bg-aomi-raised text-aomi-muted rounded-control border px-3 py-1.5 text-center type-meta leading-5">
          {content}
        </div>
      </div>
    );
  }

  if (role === "user") {
    return (
      <div className="w-full py-1.5">
        <div className="mx-auto flex max-w-3xl justify-end">
          <div className="max-w-[85%] sm:max-w-[75%]">
            <div className="text-aomi-muted mb-0.5 flex items-center justify-end gap-2 type-label">
              {timestamp ? <span className="font-mono">{timestamp}</span> : null}
              <span>You</span>
            </div>
            <div className="bg-aomi-surface-2 text-aomi-fg rounded-shell rounded-br-control px-3.5 py-2 type-body font-display whitespace-pre-wrap">
              {content}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full py-2">
      <div className="mx-auto max-w-3xl">
        <div className="text-aomi-muted mb-1 flex items-center gap-2 type-label">
          <span className="text-aomi-muted font-medium">Aomi</span>
          {model &&
          model.toLowerCase() !== "aomi" &&
          !model.toLowerCase().includes("local mock") ? (
            <span className="text-aomi-muted">· {model}</span>
          ) : null}
          {timestamp ? <span className="font-mono">· {timestamp}</span> : null}
        </div>

        <MarkdownContent content={content} />
        {isStreaming ? (
          <span
            className="bg-aomi-muted mt-1 inline-block h-4 w-[2px] animate-pulse"
            aria-hidden
          />
        ) : null}

        {isStreaming && onStop ? (
          <button
            type="button"
            onClick={onStop}
            className={cn(
              "border-aomi-border bg-aomi-raised text-aomi-muted hover:text-aomi-fg mt-2 inline-flex items-center gap-1.5 rounded-control border px-2.5 py-1 type-label transition-colors",
            )}
          >
            <SquareIcon weight="fill" className="size-2.5" />
            Skip to end
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function TypingIndicator() {
  return (
    <div className="w-full py-2">
      <div className="mx-auto max-w-3xl">
        <div className="text-aomi-muted mb-1 type-label">
          <span className="text-aomi-muted font-medium">Aomi</span>
        </div>
        <div className="flex items-center gap-1.5" aria-label="Thinking">
          <span className="bg-aomi-muted h-1.5 w-1.5 animate-bounce rounded-full" />
          <span className="bg-aomi-muted h-1.5 w-1.5 animate-bounce rounded-full [animation-delay:var(--aomi-stagger)]" />
          <span className="bg-aomi-muted h-1.5 w-1.5 animate-bounce rounded-full [animation-delay:calc(var(--aomi-stagger)*2)]" />
        </div>
      </div>
    </div>
  );
}
