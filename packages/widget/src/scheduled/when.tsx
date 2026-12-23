"use client";

import { useEffect, useState } from "react";
import { fullTime, shortTime } from "./model";

/** A short local time that stays current, with the full one on hover. */
export function When({
  at,
  due = false,
  inline = false,
}: {
  at: number;
  /** A coming check or run. Once its time passes it is about to start. */
  due?: boolean;
  /** Inside a sentence. */
  inline?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  const distance = Math.abs(at - now);
  const every = distance < 90 ? 1000 : distance < 7200 ? 30_000 : undefined;
  useEffect(() => {
    if (!every) return;
    const timer = setInterval(() => setNow(Date.now() / 1000), every);
    return () => clearInterval(timer);
  }, [every]);
  const text = due && at <= now ? "now" : shortTime(at, now);
  return (
    <time title={fullTime(at)} className="font-mono tabular-nums">
      {inline ? text.replace(/^(?:To|Yes)/, (day) => day.toLowerCase()) : text}
    </time>
  );
}
