import { useMemo, useRef, type CSSProperties } from "react";
import { useLayer } from "./canvas";
import { formatReading, formatTime, type GuidedVisual } from "./series";
import { drawingOf } from "./pictures";
import { plainMetric, plainSubject } from "./words";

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
  ends,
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
      {ends && (
        <ul
          className="aomi-guided-ends aomi-guided-in"
          style={
            {
              "--fan-middle": ends.middle,
              "--fan-half": ends.half,
            } as CSSProperties
          }
        >
          {ends.rows.map(({ name, value }, i) => (
            <li key={i}>
              <span>{name}</span> <b>{value}</b>
            </li>
          ))}
        </ul>
      )}
      {(caption || reading || ends) && (
        <figcaption className="aomi-guided-in">
          {caption ||
            (ends && (
              <>
                {ends.note} ·{" "}
                <time dateTime={ends.asOf}>{formatTime(ends.asOf)}</time>
              </>
            )) ||
            (reading && (
              <>
                <b>{formatReading(reading)}</b>
                <span>
                  {plainSubject(reading)} · {plainMetric(reading.metric)}
                </span>
                <time dateTime={reading.asOf}>{formatTime(reading.asOf)}</time>
              </>
            ))}
        </figcaption>
      )}
    </figure>
  );
}
