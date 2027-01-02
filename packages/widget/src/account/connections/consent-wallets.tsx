"use client";

import { Notice } from "@/ui/aomi/notice";
import { useEffect, useMemo, useState } from "react";
import { CheckIcon, LockIcon } from "@/icons/ui-icons";
import type {
  AccountTransport,
  AomiConnectionWalletsUpdate,
  AomiAskMode,
} from "@aomi-labs/client";
import { titleCase } from "@/account/account-management/controls";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { AgentLabel } from "@/account/account-management/labels";
import { WalletView, type WalletViewRow } from "./wallet-view";
import { askModesOf, knownAskModes, useWalletRows } from "./use-wallet-rows";

/**
 * What a sign-in page writes once access is granted: `ready` once the
 * wallets have loaded (its button waits for it), and the one bound save, or
 * null when nothing changes (or the list could not be read, so nothing is
 * touched).
 */
export type ConsentWalletsState = {
  ready: boolean;
  update: AomiConnectionWalletsUpdate | null;
  /** The wallet ids `update` newly makes Instant. */
  instant?: string[];
  /**
   * In place of `update`: only the wallets the user moved off their saved
   * mode. The save reads the rest again and keeps them as they are.
   */
  changes?: { id: string; name: string; ask_mode: AomiAskMode }[];
  /** Who approves trades on each agent wallet now, picks included; unset when unread. */
  modes?: { name: string; ask_mode: AomiAskMode; paused: boolean }[];
};

export type ConsentWalletsProps = {
  /** A portal-session client. */
  client: { account: AccountTransport };
  /** The connection being set up, e.g. `oauth:<client id>`; its ask modes pre-fill. */
  connectionKey?: string;
  /** Its name, for "Ask in <name>". */
  name: string;
  /** The ask mode on wallets the server has none for yet (default: Ask on Aomi). */
  startAskMode?: AomiAskMode;
  /** The agent an agent-locked client is for (its MCP path names it). */
  agent?: string;
  /** The link asked for `mode=ask`: every trade waits for approval. */
  askOnly?: boolean;
  onChange: (state: ConsentWalletsState) => void;
};

/**
 * The wallet view on a sign-in page (consent, the terminal, a Telegram link):
 * every wallet of the account with the ask mode this connection will have on
 * each agent wallet, pre-filled from what the server says it has, so signing
 * in again keeps it. An agent-locked client also gets the agent's wallet, made on
 * approval.
 */
export function ConsentWallets({
  client,
  connectionKey,
  name,
  startAskMode = "ask_aomi",
  linkWallets,
  agent,
  askOnly = false,
  onChange,
}: ConsentWalletsProps & {
  /** Server preview for atomic Telegram confirmation. */
  linkWallets?: { id: string; ask_mode: AomiAskMode }[];
}) {
  const { rows, agents, failed } = useWalletRows(client);
  const start = askOnly ? "ask_aomi" : startAskMode;
  // Telegram previews already include the effective defaults and overrides.
  const known = useMemo(
    () =>
      linkWallets
        ? askModesOf(linkWallets)
        : agents && knownAskModes(agents, connectionKey),
    [agents, connectionKey, linkWallets],
  );
  const active = rows?.filter((row) => row.kind === "agent");
  const mismatch =
    linkWallets &&
    (failed ||
      (active &&
        (active.length !== linkWallets.length ||
          active.some(({ id }) => !known?.[id]))));
  const agentWallet = agent
    ? agents?.find(
        (wallet) => wallet.agent?.name === agent && wallet.archived_at === null,
      )
    : undefined;
  const pending = agent && agents && !agentWallet ? `agent:${agent}` : null;
  // Only what the user changed; the rest follows the server.
  const [picked, setPicked] = useState<Record<string, AomiAskMode>>({});
  const askModes = useMemo(
    () => ({
      ...Object.fromEntries(
        (agents ?? []).map(({ id }) => [id, known?.[id] ?? start]),
      ),
      ...(pending ? { [pending]: start } : {}),
      ...picked,
    }),
    [agents, known, pending, picked, start],
  );

  const state = useMemo<ConsentWalletsState>(() => {
    if (mismatch) return { ready: false, update: null };
    if (failed) return { ready: !agent && !askOnly, update: null };
    if (!agents || !known) return { ready: false, update: null };
    // Telegram defaults follow the bot and alert level. Only a deliberate
    // choice should survive turning alerts off.
    if (linkWallets) {
      const wallets = linkWallets.flatMap(({ id, ask_mode }) => {
        const choice = picked[id];
        return choice && choice !== ask_mode ? [{ id, ask_mode: choice }] : [];
      });
      return { ready: true, update: wallets.length ? { wallets } : null };
    }
    const wallets = agents.map((wallet) => ({
      id: wallet.id,
      ask_mode: askOnly ? "ask_aomi" : (askModes[wallet.id] ?? "ask_aomi"),
    }));
    const changed = wallets.some((entry) => entry.ask_mode !== known[entry.id]);
    if (!changed && !agent && !askOnly) return { ready: true, update: null };
    return {
      ready: true,
      instant: wallets
        .filter(
          ({ id, ask_mode }) =>
            ask_mode === "instant" && known[id] !== "instant",
        )
        .map(({ id }) => id),
      update: {
        wallets,
        ...(agent
          ? {
              agent,
              ...(pending
                ? {
                    new_agent_wallet: {
                      ask_mode: askModes[pending] ?? "ask_aomi",
                    },
                  }
                : {}),
            }
          : {}),
        ...(askOnly ? { ask_only: true } : {}),
      },
    };
  }, [
    agents,
    agent,
    askOnly,
    failed,
    known,
    askModes,
    pending,
    linkWallets,
    mismatch,
    picked,
  ]);
  useEffect(() => onChange(state), [onChange, state]);

  if (mismatch)
    return (
      <Notice>
        Wallets changed or couldn’t be loaded. Reload this page to review them.
      </Notice>
    );
  if (failed && (agent || askOnly))
    return (
      <Notice>
        Couldn’t load the required wallet settings. Reload this page to try
        again.
      </Notice>
    );
  if (!rows) return null;
  const label = agent ? titleCase(agent) : null;
  const shown: WalletViewRow[] = pending
    ? [
        {
          id: pending,
          name: label!,
          kind: "agent",
          brand: AGENT_WALLET,
          addresses: [],
          pending: (
            <>
              Created on approval ·{" "}
              <AgentLabel agent={{ name: agent!, label: label! }} />
            </>
          ),
        },
        ...rows,
      ]
    : rows;
  return (
    <div className="flex w-full flex-col gap-2">
      <WalletView
        rows={shown}
        client={name}
        askModes={askModes}
        askOnly={askOnly}
        telegramLink={!!linkWallets}
        detail={`${name} sees all`}
        onAskMode={(row, askMode) =>
          setPicked((previous) => ({ ...previous, [row.id]: askMode }))
        }
      />
      {askOnly ? (
        <p className="type-meta text-aomi-muted flex items-start gap-1.5">
          <LockIcon className="mt-px size-3.5 shrink-0" />
          This connection requires your approval on Aomi for every trade.
        </p>
      ) : (
        <p className="type-meta text-aomi-muted flex items-start gap-1.5">
          <CheckIcon className="mt-px size-3.5 shrink-0" />
          Seeing a wallet never spends from it.
        </p>
      )}
    </div>
  );
}
