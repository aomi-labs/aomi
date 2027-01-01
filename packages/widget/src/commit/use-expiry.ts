import { useState, useEffect } from "react";
import { timeUntil } from "@/lib/format";

/** Whether a time has passed. Renders again only when it does. */
export function usePassed(at: number | undefined): boolean {
  const [, tick] = useState(0);
  useEffect(() => {
    if (at === undefined) return;
    const left = at * 1000 - Date.now();
    if (left <= 0) return;
    const timer = setTimeout(
      () => tick((n) => n + 1),
      Math.min(left, 2 ** 31 - 1),
    );
    return () => clearTimeout(timer);
  }, [at]);
  return at !== undefined && at * 1000 <= Date.now();
}

/** `expires in 8:41`, ticking; `expires in 23 h` above an hour. */
export function useExpiry(expiresAt: number | undefined): string | undefined {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (expiresAt === undefined) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  if (expiresAt === undefined) return undefined;
  const left = Math.max(0, Math.round(expiresAt - now / 1000));
  if (!left) return "expired";
  if (left >= 3600) return `expires in ${timeUntil(expiresAt)}`;
  return `expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}
