import { useMemo, useRef } from "react";
import { useLayer } from "./canvas";
import { formatReading, formatTime, type GuidedVisual } from "./series";
import { drawingOf } from "./pictures";

/** The picture beside an answer. It keeps room for the canvas, which draws in
 * it, and puts the caption underneath. */
export function GuidedPicture({
  visual,
  question,
}: {
  visual?: GuidedVisual;
  question?: boolean;
}) {
  // A parent that renders again hands over an equal visual, not the same one.
  const key = JSON.stringify(visual);
  const drawing = useMemo(() => drawingOf(visual), [key]);
  return question && drawing.name === "pearl" ? null : <Figure {...drawing} />;
}

function Figure({
  name,
  layer,
  label,
  reading,
  caption,
}: ReturnType<typeof drawingOf>) {
  const room = useRef<HTMLDivElement>(null);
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
                  {reading.subject} · {reading.metric.replaceAll("_", " ")}
                </span>
                <time dateTime={reading.asOf}>{formatTime(reading.asOf)}</time>
              </>
            ))}
        </figcaption>
      )}
    </figure>
  );
}
