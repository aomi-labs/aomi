import { useCallback, useEffect, useRef, useState } from "react";
import type { AomiWalletRules } from "@aomi-labs/client";
import type { useShellAomi } from "@/account/transport";

type Held = ReadonlyMap<string, AomiWalletRules | "failed">;

/** Several wallets' rules by id; a late read never undoes a write. */
export function useRules(
  aomi: ReturnType<typeof useShellAomi>,
  ids: readonly string[],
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
      const land = (next: AomiWalletRules | "failed") => {
        if (!current()) return;
        setHeld((now) =>
          // A failed refresh keeps what was read before.
          next === "failed" && now.has(id) ? now : new Map(now).set(id, next),
        );
      };
      aomi.account.rules.get(id).then(land, () => land("failed"));
    },
    [aomi],
  );
  const wanted = ids.join();
  useEffect(() => {
    if (wanted) wanted.split(",").forEach(read);
  }, [wanted, read]);
  const set = useCallback((next: AomiWalletRules) => {
    take(next.agent_wallet_id);
    setHeld((now) => new Map(now).set(next.agent_wallet_id, next));
  }, []);
  return { held, read, set };
}
