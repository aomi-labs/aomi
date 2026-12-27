"use client";

import { Children, isValidElement, useRef, type ReactNode } from "react";
import { AnimatePresence, LazyMotion, domMax } from "motion/react";
import * as m from "motion/react-m";
import { DURATION, still } from "./motion";

const FOLDED = { height: 0, opacity: 0 };
const MOVE = {
  duration: DURATION.slow / 1000,
  ease: [0.2, 0.8, 0.2, 1],
} as const;

/**
 * A list whose rows (children with a `key`) make room when they arrive and
 * close up when they leave, while someone looks. The first load, a filter and
 * another page change many rows at once and stay still.
 */
export function LiveRows({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(isValidElement);
  const keys = rows.map((row) => String(row.key));
  const last = useRef({ keys, moves: false });
  if (keys.join() !== last.current.keys.join()) {
    const before = last.current.keys;
    const changed =
      keys.filter((key) => !before.includes(key)).length +
      before.filter((key) => !keys.includes(key)).length;
    last.current = { keys, moves: before.length > 0 && changed <= 3 };
  }
  const moves = last.current.moves;
  if (still())
    return rows.map((row) => (
      <div key={row.key} className="min-w-0">
        {row}
      </div>
    ));
  return (
    <LazyMotion features={domMax}>
      <AnimatePresence initial={false} custom={moves}>
        {rows.map((row) => (
          <m.div
            key={row.key}
            className="min-w-0"
            custom={moves}
            initial={moves ? { ...FOLDED, overflow: "hidden" } : false}
            animate={{
              height: "auto",
              opacity: 1,
              transitionEnd: { overflow: "visible" },
            }}
            exit="gone"
            variants={{
              gone: (moving: boolean) => ({
                ...FOLDED,
                overflow: "hidden",
                transition: moving ? MOVE : { duration: 0 },
              }),
            }}
            transition={MOVE}
          >
            {row}
          </m.div>
        ))}
      </AnimatePresence>
    </LazyMotion>
  );
}
