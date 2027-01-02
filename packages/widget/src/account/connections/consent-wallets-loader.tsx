"use client";

import { lazy, Suspense, useCallback, useRef, useState } from "react";
import {
  AomiApiError,
  POLICY_ERROR_CODES,
  type AccountTransport,
  type AomiConnectionWalletsUpdate,
} from "@aomi-labs/client";
import type {
  ConsentWalletsProps,
  ConsentWalletsState,
} from "./consent-wallets";
import type { ConsentWalletApprovalsProps } from "./consent-wallet-approvals";

export type { ConsentWalletApprovalsProps } from "./consent-wallet-approvals";
export type {
  ConsentWalletsProps,
  ConsentWalletsState,
} from "./consent-wallets";

// Only the sign-in pages show it, so it loads only there.
const Wallets = lazy(() =>
  import("./consent-wallets").then((module) => ({
    default: module.ConsentWallets,
  })),
);

const Approvals = lazy(() =>
  import("./consent-wallet-approvals").then((module) => ({
    default: module.ConsentWalletApprovals,
  })),
);

/** An ordinary consent page's agent wallets; see `consent-wallet-approvals.tsx`. */
export function ConsentWalletApprovals(props: ConsentWalletApprovalsProps) {
  return (
    <Suspense fallback={null}>
      <Approvals {...props} />
    </Suspense>
  );
}

/** The wallet view of a sign-in page; see `consent-wallets.tsx`. */
export function ConsentWallets(props: ConsentWalletsProps) {
  return (
    <Suspense fallback={null}>
      <Wallets {...props} />
    </Suspense>
  );
}

/**
 * `changes` as the full list the server wants. A wallet left out of a write
 * goes back to the default, so everything saved for the connection is read
 * again and sent back untouched, keys the page does not show included.
 */
async function mergeChanges(
  { connections, wallets }: AccountTransport,
  key: string,
  changes: NonNullable<ConsentWalletsState["changes"]>,
  signal?: AbortSignal,
): Promise<{ update: AomiConnectionWalletsUpdate; instant: string[] }> {
  const [listed, agents] = await Promise.all([
    connections.list({ signal }),
    wallets.agentWallets({ signal, includeDelegations: true }),
  ]);
  // A client not connected yet is unlisted, but may have settings.
  const saved =
    listed.connections.find((entry) => entry.key === key)?.wallets ??
    agents.wallets.flatMap((wallet) => {
      const entry = wallet.connections.find((item) => item.key === key);
      return entry && wallet.archived_at === null
        ? [{ id: wallet.id, ask_mode: entry.ask_mode }]
        : [];
    });
  const modes = new Map(saved.map(({ id, ask_mode }) => [id, ask_mode]));
  const instant = changes
    .filter(
      ({ id, ask_mode }) =>
        ask_mode === "instant" && modes.get(id) !== "instant",
    )
    .map(({ id }) => id);
  for (const { id, ask_mode } of changes) modes.set(id, ask_mode);
  return {
    update: {
      wallets: [...modes].map(([id, ask_mode]) => ({ id, ask_mode })),
    },
    instant,
  };
}

/**
 * A sign-in page's ask modes: hand `onChange` to `ConsentWallets`, keep its
 * button off until `ready`, and `save` the connection's ask modes before granting
 * access. Nothing is written when nothing changed; a failed write leaves
 * the connection on its default ask modes. `note` is a line to show with the
 * result: the refusal's code, or the Instant left for an admin wallet to sign.
 *
 * Instant on a wallet whose admin is a wallet is refused with 403
 * `rules_signature_required`, for the whole write. As in Settings, those
 * wallets are then written on Ask and their Instant filed as a policy change.
 */
export function useConsentAskModes(client: { account: AccountTransport }) {
  const state = useRef<ConsentWalletsState>({ ready: false, update: null });
  const [ready, setReady] = useState(false);
  const [changes, setChanges] = useState<
    NonNullable<ConsentWalletsState["changes"]>
  >([]);
  const [modes, setModes] = useState<ConsentWalletsState["modes"]>();
  const onChange = useCallback((next: ConsentWalletsState) => {
    state.current = next;
    setReady(next.ready);
    if (next.changes) setChanges(next.changes);
    setModes(next.modes);
  }, []);
  const save = useCallback(
    async (
      key: string,
      signal?: AbortSignal,
    ): Promise<{ saved: boolean; note?: string }> => {
      let { update, instant = [] } = state.current;
      const picked = state.current.changes;
      if (picked?.length) {
        const merged = await mergeChanges(
          client.account,
          key,
          picked,
          signal,
        ).catch(() => null);
        if (!merged || signal?.aborted) return { saved: false };
        ({ update, instant } = merged);
      }
      if (!update) return { saved: true };
      const { connections, policy } = client.account;
      const write = (held: string[] = []) =>
        connections
          .setConnectionWallets(
            key,
            {
              ...update,
              wallets: update.wallets.map((entry) =>
                held.includes(entry.id)
                  ? { ...entry, ask_mode: "ask_aomi" }
                  : entry,
              ),
            },
            { signal },
          )
          .then(
            () => null,
            (error: unknown) =>
              error instanceof AomiApiError ? error.code : "unknown",
          );
      const refused = await write();
      if (signal?.aborted) return { saved: false };
      if (refused !== POLICY_ERROR_CODES.signatureRequired)
        return refused ? { saved: false, note: refused } : { saved: true };
      // A wallet whose rules can't be read is held too, so the write lands.
      const held = (
        await Promise.all(
          instant.map((id) =>
            policy.get(id, { signal }).then(
              (rules) => ({ id, rules }),
              () => ({ id, rules: null }),
            ),
          ),
        )
      ).filter(({ rules }) => rules?.admin.kind !== "aomi_managed");
      if (signal?.aborted) return { saved: false };
      const again = await write(held.map(({ id }) => id));
      if (signal?.aborted) return { saved: false };
      if (again) return { saved: false, note: again };
      const filed = await Promise.all(
        held.map(({ id }) => policy.change(id, { instant: [key] }, { signal })),
      ).then(
        () => true,
        () => false,
      );
      const names = held
        .map(({ id, rules }) => `"${rules?.wallet_name ?? id}"`)
        .join(", ");
      return {
        saved: true,
        note: `Instant on ${names} needs its admin wallet to sign, so it asks for now. ${filed ? "Approve it in Settings → Policies." : "Turn it on in Settings → Connections."}`,
      };
    },
    [client],
  );
  return { onChange, ready, changes, modes, save };
}
