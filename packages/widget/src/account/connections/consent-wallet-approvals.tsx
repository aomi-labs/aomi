"use client";

import { useEffect, useMemo, useState } from "react";
import type { AccountTransport, AomiAskMode } from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { LockIcon } from "@/icons/ui-icons";
import { Notice } from "@/ui/aomi/notice";
import { SectionHeader } from "@/ui/aomi/section-header";
import { agentWalletsQuery, connectionsQuery } from "@/account/account-queries";
import type { ConsentWalletsState } from "./consent-wallets";
import { knownAskModes, walletViewRows } from "./use-wallet-rows";
import { WalletView } from "./wallet-view";

export type ConsentWalletApprovalsProps = {
  /** A portal-session client. */
  client: { account: AccountTransport };
  /** The connection asking for access, e.g. `oauth:<client id>`. */
  connectionKey: string;
  /** Its name, for "Ask in <name>". */
  name: string;
  onChange: (state: ConsentWalletsState) => void;
};

/** A list that hangs must not hold the page: it then counts as unread. */
const READ_TIMEOUT = 10_000;

/**
 * Who approves trades on an ordinary consent page: each agent wallet with the
 * ask mode this connection has now. An account without agent wallets sees
 * nothing. Changing one is optional: `onChange` reports only the wallets moved
 * off their saved mode, and is `ready` once the list was read or failed.
 */
export function ConsentWalletApprovals({
  client,
  connectionKey,
  name,
  onChange,
}: ConsentWalletApprovalsProps) {
  const [agentsQuery, clientsQuery] = useMemo(
    () => [agentWalletsQuery(client, true), connectionsQuery(client)] as const,
    [client],
  );
  const agents = useDisplayQuery({
    ...agentsQuery,
    staleTime: 0,
    fetcher: (signal) =>
      agentsQuery.fetcher(
        AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT)]),
      ),
  });
  const connections = useDisplayQuery({
    ...clientsQuery,
    staleTime: 0,
    fetcher: (signal) =>
      clientsQuery.fetcher(
        AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT)]),
      ),
  });
  const connection = connections.data?.connections.find(
    ({ key }) => key === connectionKey,
  );
  const askOnly = Boolean(connection?.ask_only);
  const [picked, setPicked] = useState<Record<string, AomiAskMode>>({});
  const wallets = agents.data?.wallets;
  const pauseAll = agents.data?.pause_all;
  const failed =
    (agents.isError && !agents.data) ||
    (connections.isError && !connections.data);
  const loaded = Boolean(agents.data && connections.data);
  const rows = useMemo(
    () =>
      walletViewRows(wallets ?? [], []).map((row) => ({
        ...row,
        paused: row.paused || pauseAll,
      })),
    [wallets, pauseAll],
  );
  const known = useMemo(
    () => knownAskModes(wallets ?? [], connectionKey),
    [wallets, connectionKey],
  );
  // A wallet paused meanwhile can't be changed here, so its pick is dropped.
  const picks = useMemo(
    () =>
      Object.fromEntries(
        rows.flatMap(({ id, paused }) =>
          picked[id] && !paused ? [[id, picked[id]]] : [],
        ),
      ),
    [picked, rows],
  );
  const changes = useMemo(
    () =>
      askOnly
        ? []
        : rows.flatMap(({ id, name }) => {
            const ask_mode = picks[id];
            return ask_mode && ask_mode !== (known[id] ?? "ask_aomi")
              ? [{ id, name, ask_mode }]
              : [];
          }),
    [askOnly, known, picks, rows],
  );
  // A linked key has no row here, but may trade without asking its owner. An
  // app not connected yet is unlisted, so its saved modes are on the keys.
  const unlisted = useMemo(() => {
    const byId = new Map(wallets?.map((wallet) => [wallet.id, wallet]));
    const keys = (wallets ?? []).flatMap(({ id, name, delegation }) => {
      const ask_mode = known[id];
      return delegation && ask_mode ? [{ id, name, ask_mode }] : [];
    });
    const saved = (connection?.wallets ?? []).filter(
      ({ id, archived }) =>
        !archived &&
        !keys.some((key) => key.id === id) &&
        (byId.get(id)?.delegation || !byId.has(id)),
    );
    return [...keys, ...saved]
      .filter(({ id }) => !byId.get(id)?.archived_at)
      .map(({ id, name, ask_mode }) => ({
        name,
        ask_mode,
        paused: Boolean(byId.get(id)?.paused || pauseAll),
      }));
  }, [connection, known, pauseAll, wallets]);
  const modes = useMemo(
    () =>
      loaded
        ? [
            ...rows.map(({ id, name, paused }) => ({
              name,
              paused: Boolean(paused),
              ask_mode: picks[id] ?? known[id] ?? "ask_aomi",
            })),
            ...unlisted,
          ].map((mode) =>
            askOnly ? { ...mode, ask_mode: "ask_aomi" as const } : mode,
          )
        : undefined,
    [askOnly, known, loaded, picks, rows, unlisted],
  );
  useEffect(
    () => onChange({ ready: loaded || failed, update: null, changes, modes }),
    [changes, failed, loaded, modes, onChange],
  );

  if (failed)
    return (
      <Notice
        onRetry={() => {
          void agents.refetch();
          void connections.refetch();
        }}
      >
        Couldn’t load who approves trades.
      </Notice>
    );
  // Most people have no agent wallet, so loading holds no space for one.
  if (!loaded) return null;
  const inClient = (modes ?? [])
    .filter(({ ask_mode, paused }) => ask_mode === "ask_client" && !paused)
    .map((wallet) => wallet.name);
  if (!rows.length && !inClient.length) return null;
  return (
    <div className="flex w-full flex-col gap-2">
      <SectionHeader title="Who approves trades" />
      {rows.length ? (
        <WalletView
          rows={rows}
          client={name}
          askModes={{ ...known, ...picks }}
          askOnly={askOnly}
          title={null}
          pausedAskMode
          compact
          onAskMode={(row, askMode) =>
            setPicked((previous) => ({ ...previous, [row.id]: askMode }))
          }
        />
      ) : null}
      {askOnly ? (
        <p className="type-meta text-aomi-muted flex items-start gap-1.5">
          <LockIcon className="mt-px size-3.5 shrink-0" />
          This connection requires your approval on Aomi for every trade.
        </p>
      ) : inClient.length ? (
        <p className="type-meta text-pretty">
          {name} can approve its own trades from {inClient.join(", ")}.
        </p>
      ) : null}
    </div>
  );
}
