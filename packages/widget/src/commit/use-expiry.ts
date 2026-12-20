import { useState, useEffect } from "react";

/** `expires in 8:41`, ticking. */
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
  return `expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}
