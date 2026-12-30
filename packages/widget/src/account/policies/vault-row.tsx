"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowSquareOutIcon } from "@/icons/ui-icons";
import { shortAddress } from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { isExpectedWalletCancellation } from "@/wallet/picker/wallet-cancellation";
import { Notice } from "@/ui/aomi/notice";
import { ChainMark, INPUT, PickChip, tokenGlyph } from "./policies-view";
import {
  exactAmount,
  holdingsLine,
  nonzero,
  parseWithdrawAmount,
  tokenKey,
  type VaultAsset,
  type VaultHolding,
  type VaultPlace,
  type VaultToken,
} from "./vault-model";
import type { WithdrawAsset } from "./vault-withdraw";
import { Fold } from "@/ui/aomi/fold";
import { STATES } from "@/ui/aomi/states";

export type ReadBalances<A extends VaultAsset = WithdrawAsset> = (
  tokens: readonly VaultToken<A>[],
) => Promise<VaultHolding<A>[]>;

/** Moves `amount` of `asset` out of the vault; `no_vault` if it has no code yet. */
export type WithdrawVault<A extends VaultAsset = WithdrawAsset> = (
  asset: A,
  amount: bigint,
) => Promise<"sent" | "no_vault">;

// The wallet RPC can confirm before balance reads catch up.
function useVaultBalances<A extends VaultAsset>(
  read: ReadBalances<A>,
  tokens: readonly VaultToken<A>[],
  retryDelayMs: number,
) {
  const [holdings, setHoldings] = useState<VaultHolding<A>[] | null>(null);
  const [failed, setFailed] = useState(false);
  const live = useRef(true);
  const latest = useRef({ read, tokens });
  const reads = useRef(0);
  useEffect(() => {
    latest.current = { read, tokens };
  });
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const id = (reads.current += 1);
    try {
      const next = await latest.current.read(latest.current.tokens);
      if (live.current && id === reads.current) {
        setHoldings(next);
        setFailed(next.length < latest.current.tokens.length);
      }
      return next;
    } catch {
      if (live.current && id === reads.current) setFailed(true);
      return null;
    }
  }, []);

  const key = tokens.map(tokenKey).join(",");
  useEffect(() => {
    void load();
  }, [load, key]);

  /** Read again until the balance of the withdrawn token `key` changes. */
  const refresh = async (before: readonly VaultHolding<A>[], key: string) => {
    const rawOf = (list: readonly VaultHolding<A>[]) =>
      list.find((entry) => tokenKey(entry.token) === key)?.raw;
    for (let attempt = 0; attempt < 4 && live.current; attempt += 1) {
      const next = await load();
      if (!next || rawOf(next) !== rawOf(before)) return;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  };
  return { holdings, failed, reload: load, refresh };
}

export function VaultRow<A extends VaultAsset = WithdrawAsset>({
  vault,
  tokens,
  readBalances,
  withdraw,
  signer,
  terms = "Valid for 10 minutes. You pay the network fee.",
  retryDelayMs = 2_000,
}: {
  vault: VaultPlace;
  /** What to read; none when `readBalances` finds the tokens itself. */
  tokens: readonly VaultToken<A>[];
  readBalances: ReadBalances<A>;
  withdraw: WithdrawVault<A>;
  signer: { canSign: boolean; hint: string | null };
  /** Beside the button that signs. */
  terms?: string;
  retryDelayMs?: number;
}) {
  const { holdings, failed, reload, refresh } = useVaultBalances(
    readBalances,
    tokens,
    retryDelayMs,
  );
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);

  const held = nonzero(holdings ?? []);
  const chosen = held.find((entry) => tokenKey(entry.token) === picked);
  // A token that disappears while the form is open never hands its amount to another.
  useEffect(() => {
    if (!open || chosen) return;
    setDraft("");
    setPicked(held[0] ? tokenKey(held[0].token) : null);
  }, [open, chosen, held]);
  const address = shortAddress(vault.address);

  const close = () => {
    setOpen(false);
    setPicked(null);
    setDraft("");
    setProblem(null);
    setError(null);
  };

  const submit = async () => {
    if (busy || !chosen) return;
    const parsed = parseWithdrawAmount(draft, chosen.token, chosen.raw);
    if ("error" in parsed) {
      setProblem(parsed.error);
      return;
    }
    setBusy(true);
    setProblem(null);
    setError(null);
    try {
      const outcome = await withdraw(chosen.token.asset, parsed.amount);
      if (outcome === "no_vault") {
        setEmpty(true);
        return;
      }
      close();
      setNotice("Withdrawn.");
      await refresh(holdings ?? [], tokenKey(chosen.token));
    } catch (cause) {
      const raw = cause instanceof Error ? cause.message : "";
      setError(
        isExpectedWalletCancellation(cause)
          ? "Declined in your wallet. Nothing was withdrawn."
          : raw || "That didn’t go through. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-vault={vault.key} className="flex flex-col gap-2 px-3.5 py-3">
      <div className="flex items-center gap-2">
        <p className="type-control flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
          <span>Vault</span>
          {vault.explorer ? (
            <a
              href={vault.explorer}
              target="_blank"
              rel="noreferrer"
              className="type-address text-aomi-muted hover:text-aomi-fg inline-flex items-center gap-1 underline-offset-2 hover:underline"
            >
              {address}
              <ArrowSquareOutIcon aria-hidden className="size-3" />
            </a>
          ) : (
            <span className="type-address text-aomi-muted">{address}</span>
          )}
          <ChainMark chain={vault.chain} />
        </p>
        {notice ? (
          <span role="status" className="type-meta font-medium">
            {notice}
          </span>
        ) : null}
        <AomiButton
          variant="primary"
          size="sm"
          aria-expanded={open}
          disabled={busy || !signer.canSign || held.length === 0}
          onClick={() => {
            if (open) return close();
            setNotice(null);
            setEmpty(false);
            setPicked(tokenKey(held[0]!.token));
            setOpen(true);
          }}
        >
          Withdraw
        </AomiButton>
      </div>

      <p className="type-meta text-aomi-muted flex items-center gap-2">
        {failed ? (
          <>
            {holdingsLine(holdings ?? [])
              ? `${holdingsLine(holdings ?? [])} · `
              : null}
            Couldn’t read {holdings?.length ? "every" : "the"} balance.
            <button
              type="button"
              onClick={() => void reload()}
              className="hover:text-aomi-fg underline underline-offset-2"
            >
              Try again
            </button>
          </>
        ) : holdings === null ? (
          "Reading the balance…"
        ) : (
          (holdingsLine(holdings) ?? "Nothing in the vault.")
        )}
      </p>
      {!signer.canSign && signer.hint ? (
        <p className="type-meta text-aomi-muted">{signer.hint}</p>
      ) : null}

      <Fold open={open && (empty || !!chosen)} className="-mt-2">
        {empty ? (
          <p className="type-meta text-aomi-muted pt-2">
            Nothing to withdraw yet. Your vault is created with your first
            trade.
          </p>
        ) : chosen ? (
          <div
            role="group"
            aria-label="Withdraw from vault"
            className="flex flex-col gap-2.5 pt-2"
          >
            <div
              role="group"
              aria-label="Token"
              className="flex flex-wrap gap-1.5"
            >
              {held.map((entry) => (
                <PickChip
                  key={tokenKey(entry.token)}
                  icon={tokenGlyph(entry.token.symbol)}
                  label={entry.token.symbol}
                  selected={entry === chosen}
                  onClick={() => {
                    if (busy) return;
                    setPicked(tokenKey(entry.token));
                    setDraft("");
                    setProblem(null);
                  }}
                />
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                inputMode="decimal"
                aria-label="Amount"
                placeholder="Amount"
                disabled={busy}
                className={cn(INPUT, "min-w-0 flex-1 tabular-nums")}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setProblem(null);
                }}
              />
              <AomiButton
                size="sm"
                disabled={busy}
                onClick={() => {
                  setDraft(exactAmount(chosen.raw, chosen.token.decimals));
                  setProblem(null);
                }}
              >
                Max
              </AomiButton>
            </div>
            {problem ? (
              <p className="type-meta text-aomi-danger">{problem}</p>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="type-meta text-aomi-muted min-w-0 flex-1">
                {terms}
              </p>
              <AomiButton
                variant="primary"
                size="sm"
                disabled={busy || !signer.canSign}
                onClick={() => void submit()}
              >
                {busy ? STATES.signing.label : "Sign and send"}
              </AomiButton>
              <AomiButton
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={close}
              >
                Cancel
              </AomiButton>
            </div>
          </div>
        ) : null}
      </Fold>
      {error ? <Notice>{error}</Notice> : null}
    </div>
  );
}
