import { useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { useIsomorphicLayoutEffect } from "./trace-motion";

// A display boundary, never a Markdown rewrite. Render the original source
// through the normal parser, including its link and reference validation.
export function replyFrame(text: string, from: number, budget: number) {
  let i = from;
  while (i < text.length && budget-- > 0) {
    if (text[i] === "{") {
      if (i + 1 === text.length) break;
      if (text[i + 1] === "{") {
        // Match the reference grammar's 240-character bound, including
        // a closing delimiter split between two events.
        let j = i + 2;
        const delimiter = text.startsWith("prompt:", j) ? /[{}\r\n]/ : /[{}\s]/;
        while (j < text.length && j - i <= 242 && !delimiter.test(text[j]!))
          j++;
        if (j === text.length || (text[j] === "}" && j + 1 === text.length))
          break;
        if (text.startsWith("}}", j)) {
          i = j + 2;
          continue;
        }
      }
    }
    if (text[i] === "[") {
      const end = linkEnd(text, i);
      if (end === undefined) break;
      i = end;
      continue;
    }
    // GFM auto-links bare URLs. A partial destination must not be clickable.
    if (text[i] === "h" && (!i || /[\s(<]/.test(text[i - 1]!))) {
      const url = text.slice(i, i + 2049);
      if ("https://".startsWith(url) || "http://".startsWith(url)) break;
      const match = /^https?:\/\/[^\s<>]*/.exec(url);
      if (match && match[0].length <= 2048) {
        if (i + match[0].length === text.length) break;
        i += match[0].length;
        continue;
      }
    }
    const point = text.codePointAt(i)!;
    if (point >= 0xd800 && point <= 0xdbff && i + 1 === text.length) break;
    i += point > 0xffff ? 2 : 1;
  }
  return text.slice(0, i);
}

// Wait for both the label and destination. Bound ambiguous prose (e.g.
// an unmatched bracket) to one line, and allow nested or escaped delimiters.
function linkEnd(text: string, start: number) {
  let depth = 1;
  let destination = false;
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === "\n" || i - start > (destination ? 2048 : 160))
      return start + 1;
    if (text[i] === "\\") {
      i++;
      continue;
    }
    if (text[i] === (destination ? "(" : "[")) depth++;
    if (text[i] !== (destination ? ")" : "]") || --depth) continue;
    if (destination) return i + 1;
    if (i + 1 === text.length) return undefined;
    if (text[i + 1] !== "(") return start + 1;
    destination = true;
    depth = 1;
    i++;
  }
  return undefined;
}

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
