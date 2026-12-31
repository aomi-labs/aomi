"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AomiMark } from "@/ui/aomi-mark";
import { LivingMark, type MarkState } from "@/ui/living-mark";

const RowMark = createContext<((state: MarkState) => void) | undefined>(
  undefined,
);

/** The row's mark acts out what the turn inside it is doing. */
export function useRowMark(state: MarkState) {
  const show = useContext(RowMark);
  useEffect(() => show?.(state), [show, state]);
  // A quick reply can lose its trace in the same render that completes it.
  useEffect(() => () => show?.("idle"), [show]);
}

/** Reserve the avatar gutter only while a mobile reader pulls a turn right. */
export function AssistantMessageRow({
  showMark,
  children,
}: {
  showMark: boolean;
  children: ReactNode;
}) {
  const start = useRef<{ x: number; y: number; horizontal: boolean } | null>(
    null,
  );
  const [offset, setOffset] = useState(0);
  const [mark, setMark] = useState<MarkState>("idle");
  const reset = () => {
    start.current = null;
    setOffset(0);
  };

  return (
    <div
      className="aui-assistant-message-row group/row relative flex w-full gap-3 px-0 md:px-3"
      onTouchStart={(event) => {
        if (
          !showMark ||
          event.touches.length !== 1 ||
          window.matchMedia("(min-width: 768px)").matches
        )
          return;
        const target = event.target as HTMLElement;
        if (target.closest("button, a, input, textarea, [role='slider'], pre"))
          return;
        start.current = {
          x: event.touches[0].clientX,
          y: event.touches[0].clientY,
          horizontal: false,
        };
      }}
      onTouchMove={(event) => {
        if (!start.current) return;
        if (event.touches.length !== 1) {
          reset();
          return;
        }
        const dx = event.touches[0].clientX - start.current.x;
        const dy = event.touches[0].clientY - start.current.y;
        if (!start.current.horizontal) {
          if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
            reset();
            return;
          }
          if (dx < 8 || dx <= Math.abs(dy)) return;
          start.current.horizontal = true;
        }
        setOffset(Math.min(40, Math.max(0, dx * 0.55)));
      }}
      onTouchEnd={reset}
      onTouchCancel={reset}
    >
      {showMark && (
        <>
          <LivingMark state={mark} className="mt-px hidden md:block" />
          {/* A working line carries its own mark on phones. */}
          <span
            className="pointer-events-none absolute top-0.5 left-0 group-has-[.aui-working-trace_.aui-living-mark]/row:hidden md:hidden"
            style={{ opacity: offset / 40 }}
            aria-hidden
          >
            <AomiMark size={26} />
          </span>
        </>
      )}
      <div
        className="duration-base min-w-0 flex-1 transition-transform motion-reduce:transition-none"
        style={{
          transform: offset ? `translateX(${offset}px)` : undefined,
          transitionDuration: offset ? "0ms" : undefined,
        }}
      >
        <RowMark.Provider value={setMark}>{children}</RowMark.Provider>
      </div>
    </div>
  );
}
