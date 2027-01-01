import { useCallback, useEffect, useRef, useState } from "react";
import {
  AomiApiError,
  type AomiProtection,
  type AomiProtectionPlan,
} from "@aomi-labs/client";
import type { useShellAomi } from "@/account/transport";

/** How often a signed chain is read again until it is live (ms). */
const AGAIN = 2_500;

/** Something was signed, and the chain has not said so yet. */
const isMoving = ({ open, chains }: AomiProtection) =>
  chains.some(({ state }) => state === "changing") ||
  Boolean(
    open?.steps.some(({ state }) => state === "signed" || state === "sent"),
  );

/**
 * A wallet's protection, read again while a chain is catching up.
 * `null`: this server or connection has none to show.
 */
export function useProtection(
  aomi: ReturnType<typeof useShellAomi>,
  id: string | undefined,
) {
  const [held, setHeld] = useState<{
    id: string;
    protection: AomiProtection | "failed" | null;
  }>();
  const turn = useRef(0);
  const read = useCallback(async (): Promise<AomiProtection | null> => {
    if (!id) return null;
    const mine = ++turn.current;
    try {
      const protection = await aomi.account.protection.get(id);
      if (mine === turn.current) setHeld({ id, protection });
      return protection;
    } catch (error) {
      const none = error instanceof AomiApiError && error.status === 404;
      if (mine === turn.current)
        setHeld((now) =>
          // A failed refresh keeps what was read before.
          now?.id === id && now.protection && now.protection !== "failed"
            ? { ...now }
            : { id, protection: none ? null : "failed" },
        );
      throw error;
    }
  }, [aomi, id]);
  useEffect(() => {
    read().catch(() => undefined);
  }, [read]);
  const current = held?.id === id ? held : undefined;
  useEffect(() => {
    const { protection } = current ?? {};
    if (!protection || protection === "failed" || !isMoving(protection)) return;
    const timer = window.setTimeout(
      () => void read().catch(() => undefined),
      AGAIN,
    );
    return () => window.clearTimeout(timer);
  }, [current, read]);
  /** A plan the server just answered with, newer than any read under way. */
  const take = useCallback((open: AomiProtectionPlan) => {
    if (!open.id) return;
    turn.current++;
    setHeld((now) =>
      now?.protection && now.protection !== "failed"
        ? {
            ...now,
            protection: { ...now.protection, open: open.done ? null : open },
          }
        : now,
    );
  }, []);
  return { protection: current?.protection, read, take };
}
