import { useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { useIsomorphicLayoutEffect } from "@/ui/aomi/motion";

import { replyFrame } from "@aomi-labs/client/trace";
export { replyFrame };

export function useStreamingReply(text: string, streaming: boolean) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(() =>
    streaming ? replyFrame(text, 0, Infinity) : text,
  );
  const latest = useRef(text);
  const lastFrame = useRef(0);
  // History, interruptions and replacement snapshots must never replay a
  // previous message. Reduced motion still hides unfinished markup.
  const visible = useMemo(() => {
    if (!streaming) return text;
    if (reduced || !text.startsWith(shown))
      return replyFrame(text, 0, Infinity);
    return shown;
  }, [text, streaming, reduced, shown]);

  useIsomorphicLayoutEffect(() => {
    latest.current = text;
    if (visible !== shown) setShown(visible);
  }, [text, visible, shown]);

  // New deltas update the target without cancelling a scheduled paint.
  // Stop scheduling when the only remaining text is an unfinished reference.
  const pending = streaming && !reduced && visible.length < text.length;
  const blocked = pending && replyFrame(text, visible.length, 1) === visible;
  useIsomorphicLayoutEffect(() => {
    if (!pending || blocked) {
      lastFrame.current = 0;
      return;
    }
    const frame = requestAnimationFrame((now) => {
      const elapsed = lastFrame.current
        ? Math.min(40, now - lastFrame.current)
        : 16;
      lastFrame.current = now;
      const source = latest.current;
      const remaining = source.length - visible.length;
      const budget = Math.max(
        1,
        Math.round(elapsed * Math.max(1 / 8, remaining / 140)),
      );
      setShown(replyFrame(source, visible.length, budget));
    });
    return () => cancelAnimationFrame(frame);
  }, [pending, blocked, visible]);
  return visible;
}
