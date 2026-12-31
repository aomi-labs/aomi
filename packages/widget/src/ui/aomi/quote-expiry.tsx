"use client";

import { useState } from "react";
import { useExpiry } from "@/commit/use-expiry";
import { cn } from "@/lib/cn";
import { timeUntil } from "@/lib/format";
import { Motif } from "./motif";

/**
 * The time a prepared transaction has left, under the buttons that send it: a
 * sun meeting the horizon beside the words. It turns amber for the last
 * minute. A rule change has a day, so above an hour it says the hours. Only the end is announced, so a screen reader isn't read a countdown.
 */
export function QuoteExpiry({
  expiresAt,
}: {
  /** Unix seconds. */ expiresAt: number;
}) {
  const [full] = useState(() => Math.max(60, expiresAt - Date.now() / 1000));
  const words = useExpiry(expiresAt)!;
  const seconds = Math.max(0, expiresAt - Date.now() / 1000);
  const expired = words === "expired";
  const hours = seconds >= 3600;
  const time = hours ? timeUntil(expiresAt) : /\d+:\d+/.exec(words)?.[0];
  return (
    <p
      className={cn(
        "type-meta mt-2.5 -mb-1 flex items-center justify-center gap-1.5",
        expired
          ? "text-aomi-danger"
          : seconds < 60
            ? "text-aomi-warning-ink"
            : "text-aomi-muted",
      )}
    >
      <Motif name="horizon" left={seconds / full} />
      {expired ? (
        <span role="status">Expired. Ask for a fresh one.</span>
      ) : (
        <span>
          Expires in{" "}
          <span className={hours ? undefined : "type-figure"}>{time}</span>
        </span>
      )}
    </p>
  );
}
