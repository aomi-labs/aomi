import { type RefObject, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { useIsomorphicLayoutEffect } from "@/ui/aomi/motion";

import { replyFrame } from "@aomi-labs/client/trace";
export { replyFrame };

/** Text arrives in bursts with gaps between them. What waits is spread over
 * this long, so the words keep flowing through a gap (ms). */
const DRAIN = 700;
/** How long the pace takes to follow a change (ms). */
const EASE = 160;
/** The slowest it flows while anything waits (characters a ms). */
const FLOOR = 0.04;
/** What is left when the reply ends is there within this (ms). */
const FINISH = 260;
/** The longest a reference waits for its mark (ms). */
const HOLD = 900;

/**
 * The part of a live reply to show now. `shared` carries it from the trace,
 * where a reply streams, to the answer it becomes: unset, everything received
 * so far is simply there (a reopened chat). `ready` says whether a reference's
 * mark can be drawn yet.
 */
export function useStreamingReply(
  text: string,
  streaming: boolean,
  shared?: RefObject<string | undefined>,
  ready?: (id: string) => boolean,
) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(() => {
    const before = shared?.current;
    if (before && text.startsWith(before)) return before;
    if (!streaming) return text;
    return before === undefined ? replyFrame(text, 0, Infinity) : "";
  });
  // Text that never streamed (history, a log) has nothing to finish.
  const began = useRef(streaming || shown !== text);
  began.current ||= streaming;
  // History, interruptions and replacement snapshots must never replay a
  // previous message. Reduced motion still hides unfinished markup.
  const visible = useMemo(() => {
    if (!reduced && began.current && text.startsWith(shown)) return shown;
    return streaming ? replyFrame(text, 0, Infinity) : text;
  }, [text, streaming, reduced, shown]);
  const latest = useRef({ text, visible, streaming, ready });
  const pace = useRef({ at: 0, speed: 0, credit: 0, held: 0, end: 0 });

  useIsomorphicLayoutEffect(() => {
    latest.current = { text, visible, streaming, ready };
    if (shared && (streaming || visible !== text)) shared.current = visible;
    if (visible !== shown) setShown(visible);
  });

  // New deltas update the target without cancelling a scheduled paint.
  // Stop scheduling when the only remaining text is an unfinished reference.
  const pending = !reduced && began.current && visible.length < text.length;
  const blocked =
    pending && streaming && replyFrame(text, visible.length, 1) === visible;
  useIsomorphicLayoutEffect(() => {
    const state = pace.current;
    if (!pending || blocked) {
      state.at = state.end = 0;
      return;
    }
    const show = (next: string) => {
      latest.current.visible = next;
      setShown(next);
    };
    let frame = requestAnimationFrame(function step(now) {
      frame = requestAnimationFrame(step);
      const { text, visible, streaming, ready } = latest.current;
      const elapsed = state.at ? Math.min(64, now - state.at) : 16;
      state.at = now;
      const left = text.length - visible.length;
      if (!left) return;
      if (streaming) {
        const speed = Math.max(FLOOR, left / DRAIN);
        state.speed += (speed - state.speed) * Math.min(1, elapsed / EASE);
      } else {
        state.end ||= left / FINISH;
        state.speed = Math.max(state.speed, state.end);
      }
      state.credit += state.speed * elapsed;
      if (state.credit < 1) return;
      let next = replyFrame(text, visible.length, Math.floor(state.credit));
      if (next === visible) {
        state.credit = 0;
        if (!streaming) show(text);
        return;
      }
      if (streaming && ready) {
        for (const match of next
          .slice(visible.length)
          .matchAll(/\{\{([^{}\r\n]+)\}\}/g)) {
          if (ready(match[1]!) || state.held > HOLD) continue;
          state.held += elapsed;
          next = next.slice(0, visible.length + match.index);
          break;
        }
        if (next === visible) return;
        state.held = 0;
      }
      // A link or a table's line comes whole: the words after it wait a bit.
      state.credit = Math.max(
        -24,
        state.credit - (next.length - visible.length),
      );
      show(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [pending, blocked]);
  return visible;
}
