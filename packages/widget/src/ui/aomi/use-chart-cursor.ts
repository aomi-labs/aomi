"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";

/** Line plots run edge to edge. Candle centers sit half a slot inside the plot. */
export function useChartCursor(
  count: number,
  { candles = false, captureTouch = false } = {},
) {
  const [picked, setPicked] = useState<number | null>(null);
  const latest = Math.max(0, count - 1);
  const clamp = (n: number) => Math.min(latest, Math.max(0, n));
  const index = picked === null ? latest : clamp(picked);
  const inset = candles && count ? 50 / count : 0;
  const x = (i: number) =>
    latest ? inset + (i * (100 - 2 * inset)) / latest : 50;
  const clear = () => setPicked(null);
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = box.width
      ? ((event.clientX - box.left) / box.width) * 100
      : 100;
    setPicked(
      latest
        ? clamp(Math.round(((share - inset) / (100 - 2 * inset)) * latest))
        : 0,
    );
  };
  return {
    active: picked !== null,
    index,
    x,
    clear,
    slider: {
      role: "slider",
      tabIndex: 0,
      "aria-valuemin": 0,
      "aria-valuemax": latest,
      "aria-valuenow": index,
      onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        const moves: Record<string, number> = {
          ArrowLeft: index - 1,
          ArrowDown: index - 1,
          ArrowRight: index + 1,
          ArrowUp: index + 1,
          Home: 0,
          End: latest,
        };
        const next = moves[event.key];
        if (typeof next !== "number") return;
        event.preventDefault();
        setPicked(clamp(next));
      },
      onBlur: clear,
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        if (captureTouch && event.pointerType !== "mouse")
          event.currentTarget.setPointerCapture?.(event.pointerId);
        move(event);
      },
      onPointerMove: move,
      onPointerLeave: clear,
      onPointerCancel: clear,
      onPointerUp(event: PointerEvent<HTMLDivElement>) {
        if (captureTouch && event.pointerType !== "mouse") clear();
      },
    },
  };
}
