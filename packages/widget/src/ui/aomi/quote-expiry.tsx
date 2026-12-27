"use client";

import { useState } from "react";
import { useExpiry } from "@/commit/use-expiry";
import { cn } from "@/lib/cn";
import { Motif } from "./motif";

/**
 * The time a quote has left, as a sun meeting the horizon beside the words.
 * It turns amber for the last 15 seconds. Only the end is announced, so a
 * screen reader isn't read a countdown.
 */
export function QuoteExpiry({
  expiresAt,
  className,
}: {
  /** Unix seconds. */ expiresAt: number;
  className?: string;
}) {
  const [full] = useState(() => Math.max(60, expiresAt - Date.now() / 1000));
  const words = useExpiry(expiresAt)!;
  const seconds = Math.max(0, expiresAt - Date.now() / 1000);
  const expired = words === "expired";
  const time = /\d+:\d+/.exec(words)?.[0];
  return (
    <p
      data-quote-expiry={expired ? "expired" : seconds < 15 ? "soon" : "open"}
      className={cn(
        "type-meta flex items-center gap-1.5",
        expired
          ? "text-aomi-danger"
          : seconds < 15
            ? "text-aomi-warning-ink"
            : "text-aomi-muted",
        className,
      )}
    >
      <Motif name="horizon" left={seconds / full} />
      {expired ? (
        <span role="status">Quote expired. Ask for a fresh one.</span>
      ) : (
        <span>
          Quote expires in <span className="type-figure">{time}</span>
        </span>
      )}
    </p>
  );
}
