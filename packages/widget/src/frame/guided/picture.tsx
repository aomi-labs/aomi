import { useMemo, useRef, type CSSProperties } from "react";
import { useLayer } from "./canvas";
import { formatReading, formatTime, type GuidedVisual } from "./series";
import { drawingOf } from "./pictures";
import { plainTitle } from "./words";

/** The picture beside an answer. It keeps room for the canvas, which draws in
 * it, and puts the reading underneath. */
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
  // Above a question the resting pearl would only take room.
  return question && !drawing.label ? null : <Figure {...drawing} />;
}

function Figure({
  name,
  layer,
  label,
  reading,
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
      {reading && (
        <figcaption
          className="aomi-guided-in"
          style={
            { "--guided-chars": formatReading(reading).length } as CSSProperties
          }
        >
          {ends ? (
            <>{ends.note} · </>
          ) : (
            <>
              <b>{formatReading(reading)}</b>
              <span>{plainTitle(reading)}</span>
            </>
          )}
          {label && (
            <time dateTime={reading.asOf}>{formatTime(reading.asOf)}</time>
          )}
        </figcaption>
      )}
    </figure>
  );
}
