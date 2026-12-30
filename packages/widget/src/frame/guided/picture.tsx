import { useMemo, useRef } from "react";
import { useLayer } from "./canvas";
import { formatReading, formatTime, type GuidedVisual } from "./series";
import { drawingOf } from "./drawing";

export type GuidedPictureProps = { visual?: GuidedVisual };

/** The picture beside an answer. It keeps room for the canvas, which draws in
 * it, and puts the caption underneath. */
export function GuidedPicture({ visual }: GuidedPictureProps) {
  const room = useRef<HTMLDivElement>(null);
  // A parent that renders again hands over an equal visual, not the same one.
  const key = JSON.stringify(visual);
  const { name, layer, label, reading, caption } = useMemo(
    () => drawingOf(visual),
    [key],
  );
  useLayer(room, layer);
  return (
    <figure className="aomi-guided-picture" data-picture={name}>
      <div
        ref={room}
        className="aomi-guided-room"
        {...(label
          ? { role: "img", "aria-label": label }
          : { "aria-hidden": true })}
      />
      {(caption || reading) && (
        <figcaption className="aomi-guided-in">
          {caption ||
            (reading && (
              <>
                <b>{formatReading(reading)}</b>
                <span>
                  {reading.subject} · {reading.metric}
                </span>
                <time dateTime={reading.asOf}>{formatTime(reading.asOf)}</time>
              </>
            ))}
        </figcaption>
      )}
    </figure>
  );
}
