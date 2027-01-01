import { useCallback, useEffect, useRef, useState } from "react";
import type { AomiRules } from "@aomi-labs/client";
import type { useShellAomi } from "@/account/transport";

type Held = ReadonlyMap<string, AomiRules | "failed">;

/** Wallets' rules by id; a late read never undoes a write. */
export function useRules(
  aomi: ReturnType<typeof useShellAomi>,
  id: string | undefined,
) {
  const [held, setHeld] = useState<Held>(new Map());
  const turns = useRef(new Map<string, number>());
  const take = (id: string) => {
    const turn = (turns.current.get(id) ?? 0) + 1;
    turns.current.set(id, turn);
    return () => turns.current.get(id) === turn;
  };
  const read = useCallback(
    (id: string) => {
      const current = take(id);
      const land = (next: AomiRules | "failed") => {
        if (!current()) return;
        setHeld((now) => {
          const before = now.get(id);
          // A failed refresh keeps what was read before.
          return next === "failed" && before && before !== "failed"
            ? now
            : new Map(now).set(id, next);
        });
      };
      aomi.account.rules.get(id).then(land, () => land("failed"));
    },
    [aomi],
  );
  const retry = useCallback(
    (id: string) => {
      setHeld((now) => {
        const next = new Map(now);
        next.delete(id);
        return next;
      });
      read(id);
    },
    [read],
  );
  useEffect(() => {
    if (id) read(id);
  }, [id, read]);
  const set = useCallback((next: AomiRules) => {
    take(next.wallet.id);
    setHeld((now) => new Map(now).set(next.wallet.id, next));
  }, []);
  return { rules: id ? held.get(id) : undefined, read, retry, set };
}
