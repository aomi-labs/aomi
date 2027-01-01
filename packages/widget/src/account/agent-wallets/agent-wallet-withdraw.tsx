"use client";

import { Check, CheckMark } from "@/ui/aomi/check";
import { fieldClass } from "@/ui/aomi/form-field";
import { SheetFooter, SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { cn } from "@/lib/cn";
import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import {
  CheckCircleIcon,
  GasPumpIcon,
  PlusIcon,
  ArrowSquareOutIcon,
} from "@/icons/ui-icons";
import {
  shortAddress,
  type AomiAgentWallet,
  type AomiAgentWalletBalances,
  type AomiAgentWalletNetwork,
  type CommitHandle,
} from "@aomi-labs/client";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { RowCaret } from "@/ui/aomi/action-row";
import { AomiButton } from "@/ui/aomi/button";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { LoadingPane } from "@/ui/aomi/loading-pane";
import { Segmented } from "@/ui/aomi/segmented";
import { Notice } from "@/ui/aomi/notice";
import { WaitingButton } from "@/wallet/picker/sheet-parts";
import type { WalletFamily } from "@/wallet/types";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import {
  familyOf,
  protectedChains,
} from "@/account/protection/protection-model";
import { useProtection } from "@/account/protection/use-protection";
import { ownerLeg, useOwnerSign } from "@/commit/use-owner-sign";
import { useShellAomi } from "@/account/transport";
import { BrandMark } from "@/account/account-management/controls";
import {
  AGENT_WALLET,
  walletName,
  rowTitle,
} from "@/account/account-management/wallet-model";
import { FamilyLabel } from "./family-label";
import { paysOwnGas, walletNetworks } from "./agent-wallet-model";
import { useRefreshWallets } from "./use-refresh-wallets";
import { formatUsd, plural } from "@/lib/format";
import { commitSent } from "@/sidebar/activity/presentation";
import { SignerLogo } from "@/sidebar/activity/sign-button";
import { STATES } from "@/ui/aomi/states";

/** One asset line in step 2; `balance` is unknown for a token added by address. */
type AssetPick = {
  token: string;
  symbol: string;
  balance?: string;
  amount: string;
  max: boolean;
  checked: boolean;
};

type Step =
  | { step: "network" }
  | { step: "assets"; network: AomiAgentWalletNetwork; picks: AssetPick[] }
  | { step: "destination"; network: AomiAgentWalletNetwork; picks: AssetPick[] }
  | {
      step: "sent";
      network: AomiAgentWalletNetwork;
      handle: CommitHandle;
      stays?: string;
    };

const DECIMAL = /^(?:\d+\.?\d*|\.\d+)$/;
const ADDRESS: Record<WalletFamily, RegExp> = {
  evm: /^0x[0-9a-fA-F]{40}$/,
  svm: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
};

/** A Solana address always keeps a little SOL, and so does a token account. */
const TOO_LITTLE_SOL: Record<string, string> = {
  needs_sol_for_rent: "This wallet needs a little more SOL first.",
  leaves_too_little_sol: "Send a bit less SOL, or use Max.",
  too_little_sol: "A new address needs more SOL than that.",
};

/** Why a send did not go out, in words the owner can act on. */
function withdrawError(cause: unknown): string {
  const code = (cause as { code?: string } | null)?.code;
  if (code && Object.hasOwn(TOO_LITTLE_SOL, code))
    return `Nothing was sent. ${TOO_LITTLE_SOL[code]}`;
  if (code === "insufficient_balance")
    return "Nothing was sent. The wallet holds less than that now.";
  if (code === "invalid_amount")
    return "Nothing was sent. Check the amounts and try again.";
  return "Nothing was sent. Try again.";
}

/** Ticked, with Max or a positive amount no larger than what it holds. */
function pickError(pick: AssetPick): boolean {
  if (!pick.checked || pick.max) return false;
  if (!DECIMAL.test(pick.amount) || Number(pick.amount) <= 0) return true;
  return (
    pick.balance !== undefined && Number(pick.amount) > Number(pick.balance)
  );
}

/**
 * Send in one sheet: a network (with its balances), the assets and how
 * much of each, then where to. The owner does it, not an agent: no rule stops
 * it, it uses up no limit, and it works while the wallet is paused or
 * archived. The resulting commit is approved here at once.
 */
export function AgentWalletWithdraw({
  wallet,
  rows,
  onClose,
}: {
  wallet: AomiAgentWallet;
  /** The wallet kit's rows; your own sign-in wallets are offered first. */
  rows: readonly WalletRow[];
  onClose: () => void;
}) {
  const aomi = useShellAomi();
  const families = wallet.addresses.map((address) => address.family);
  const [family, setFamily] = useState<WalletFamily>(families[0] ?? "evm");
  const [balances, setBalances] = useState<
    Partial<Record<WalletFamily, AomiAgentWalletBalances | "error">>
  >({});
  const [state, setState] = useState<Step>({ step: "network" });
  const loaded = balances[family];

  useEffect(() => {
    if (balances[family]) return;
    const controller = new AbortController();
    aomi.account.wallets
      .agentWalletBalances(wallet.id, family, { signal: controller.signal })
      .then(
        (result) => setBalances((all) => ({ ...all, [family]: result })),
        () =>
          !controller.signal.aborted &&
          setBalances((all) => ({ ...all, [family]: "error" })),
      );
    return () => controller.abort();
  }, [balances, aomi, family, wallet.id]);

  const back =
    state.step === "assets"
      ? () => setState({ step: "network" })
      : state.step === "destination"
        ? () => setState({ ...state, step: "assets" })
        : undefined;
  const header = (title: string, description: string) => (
    <SheetHeader
      title={title}
      description={description}
      onClose={onClose}
      onBack={back}
    />
  );

  return (
    <SheetStack
      onClose={onClose}
      depth={{ network: 0, assets: 1, destination: 2, sent: 3 }[state.step]}
    >
      {state.step === "network" ? (
        <>
          {header(`Send from "${wallet.name}"`, "Step 1 of 3 · pick a network")}
          <div className={sheetBody}>
            {families.length > 1 ? (
              <Segmented
                label="Address family"
                className="self-center"
                value={family}
                onChange={setFamily}
                options={families.map((value) => ({
                  value,
                  label: <FamilyLabel family={value} />,
                }))}
              />
            ) : null}
            {!loaded ? (
              <LoadingPane label="Loading balances" />
            ) : loaded === "error" ? (
              <Notice>Couldn’t load the balances. Try again.</Notice>
            ) : (
              <Networks
                balances={loaded}
                onPick={(network) =>
                  setState({
                    step: "assets",
                    network,
                    picks: network.assets.map((asset) => ({
                      token: asset.token,
                      symbol: asset.symbol,
                      balance: asset.amount,
                      amount: "",
                      max: false,
                      checked: false,
                    })),
                  })
                }
              />
            )}
          </div>
        </>
      ) : state.step === "assets" ? (
        <>
          {header(`${state.network.name} · pick assets`, "Step 2 of 3")}
          <Assets
            family={family}
            network={state.network}
            picks={state.picks}
            onChange={(picks) => setState({ ...state, picks })}
            onClose={onClose}
            onNext={() => setState({ ...state, step: "destination" })}
          />
        </>
      ) : state.step === "destination" ? (
        <>
          {header("Send to", "Step 3 of 3")}
          <Destination
            wallet={wallet}
            family={family}
            network={state.network}
            picks={state.picks}
            rows={rows}
            onClose={onClose}
            onSent={(handle, stays) =>
              setState({ step: "sent", network: state.network, handle, stays })
            }
          />
        </>
      ) : (
        <Sent
          handle={state.handle}
          stays={state.stays}
          network={state.network}
          onClose={onClose}
        />
      )}
    </SheetStack>
  );
}

function Networks({
  balances,
  onPick,
}: {
  balances: AomiAgentWalletBalances;
  onPick: (network: AomiAgentWalletNetwork) => void;
}) {
  const networks = walletNetworks(balances);
  const funded = networks.filter(
    (network) => !network.error && network.assets.length > 0,
  );
  const rest = networks.filter((network) => !funded.includes(network));
  return (
    <ListGroup>
      {funded.map((network) => (
        <button
          key={network.chain_id}
          type="button"
          onClick={() => onPick(network)}
          className="hover:bg-aomi-hover focus-visible:ring-aomi-ring block w-full text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
        >
          <ListRow
            title={network.name}
            description={plural(network.assets.length, "asset")}
            trailing={
              <>
                <span className="type-meta text-aomi-muted tabular-nums">
                  {network.usd_total !== null &&
                    formatUsd(Number(network.usd_total))}
                </span>
                <RowCaret />
              </>
            }
          />
        </button>
      ))}
      {rest.length ? (
        <ListRow
          className="opacity-50"
          title={
            funded.length
              ? plural(rest.length, "more network")
              : "Nothing to send"
          }
          description={rest
            .map((network) =>
              network.error ? `${network.name} (couldn’t read)` : network.name,
            )
            .join(", ")
            .concat(" · empty")}
        />
      ) : null}
    </ListGroup>
  );
}

/** Why Ethereum, where the wallet pays its own fee, can't take this send. */
function gasTrouble(
  network: AomiAgentWalletNetwork,
  picks: readonly AssetPick[],
): string | undefined {
  if (!paysOwnGas(network.chain_id)) return undefined;
  const native = picks.find(({ token }) => token === "native");
  const held = Number(native?.balance ?? 0);
  if (!held) return `Needs ETH on ${network.name} for gas.`;
  return native?.checked && !native.max && Number(native.amount) >= held
    ? "Leave some ETH for gas, or use Max."
    : undefined;
}

function Assets({
  family,
  network,
  picks,
  onChange,
  onClose,
  onNext,
}: {
  family: WalletFamily;
  network: AomiAgentWalletNetwork;
  picks: AssetPick[];
  onChange: (picks: AssetPick[]) => void;
  onClose: () => void;
  onNext: () => void;
}) {
  const [adding, setAdding] = useState<string | null>(null);
  const set = (index: number, change: Partial<AssetPick>) =>
    onChange(
      picks.map((pick, at) => (at === index ? { ...pick, ...change } : pick)),
    );
  const nativeMax =
    paysOwnGas(network.chain_id) &&
    picks.some((pick) => pick.checked && pick.max && pick.token === "native");
  const trouble = gasTrouble(network, picks);
  const ready =
    !trouble && picks.some((pick) => pick.checked) && !picks.some(pickError);
  const tokenKind = family === "evm" ? "ERC-20" : "SPL";
  const addToken = () => {
    const token = adding?.trim() ?? "";
    if (!ADDRESS[family].test(token)) return;
    onChange([
      ...picks,
      {
        token,
        symbol: shortAddress(token),
        amount: "",
        max: false,
        checked: true,
      },
    ]);
    setAdding(null);
  };
  return (
    <>
      <div className={sheetBody}>
        <ListGroup>
          {picks.map((pick, index) => (
            <div
              key={pick.token}
              data-asset={pick.token}
              className="flex min-h-14 items-center gap-3 px-4 py-2.5"
            >
              <Check
                aria-label={`Send ${pick.symbol}`}
                checked={pick.checked}
                onChange={(event) =>
                  set(index, { checked: event.target.checked })
                }
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="type-row truncate">{pick.symbol}</span>
                <span className="type-meta text-aomi-muted truncate">
                  {pick.token === "native" ? "native" : tokenKind}
                  {pick.balance !== undefined ? ` · ${pick.balance}` : ""}
                </span>
              </span>
              <input
                inputMode="decimal"
                aria-label={`${pick.symbol} amount`}
                aria-invalid={(pick.amount && pickError(pick)) || undefined}
                disabled={!pick.checked}
                value={pick.max ? "Max" : pick.amount}
                placeholder="0.0"
                onChange={(event) =>
                  set(index, { amount: event.target.value.trim(), max: false })
                }
                className={cn(fieldClass, "w-24 shrink-0 text-right")}
              />
              <button
                type="button"
                disabled={!pick.checked}
                onClick={() => set(index, { max: true, amount: "" })}
                className="type-meta text-aomi-accent-strong font-medium disabled:opacity-50"
              >
                Max
              </button>
            </div>
          ))}
        </ListGroup>
        {nativeMax ? (
          <p className="type-meta text-aomi-muted flex items-start gap-1.5">
            <GasPumpIcon className="mt-px size-3.5 shrink-0" />
            Max keeps enough ETH for gas.
          </p>
        ) : null}
        {trouble ? <Notice tone="warning">{trouble}</Notice> : null}
        <ListGroup>
          {adding === null ? (
            <button
              type="button"
              onClick={() => setAdding("")}
              className="hover:bg-aomi-hover focus-visible:ring-aomi-ring block w-full text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
            >
              <ListRow
                title="Add a token by address"
                trailing={<PlusIcon className="text-aomi-muted size-4" />}
              />
            </button>
          ) : (
            <div className="flex items-center gap-2 px-4 py-2.5">
              <input
                autoFocus
                value={adding}
                aria-label="Token address"
                placeholder={family === "evm" ? "0x…" : "Mint address"}
                onChange={(event) => setAdding(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") addToken();
                  if (event.key === "Escape") setAdding(null);
                }}
                className={cn(fieldClass, "flex-1")}
              />
              <AomiButton
                size="sm"
                disabled={!ADDRESS[family].test(adding.trim())}
                onClick={addToken}
              >
                Add
              </AomiButton>
            </div>
          )}
        </ListGroup>
      </div>
      <SheetFooter>
        <AomiButton onClick={onClose}>Cancel</AomiButton>
        <AomiButton variant="primary" disabled={!ready} onClick={onNext}>
          Next
        </AomiButton>
      </SheetFooter>
    </>
  );
}

function Destination({
  wallet,
  family,
  network,
  picks,
  rows,
  onClose,
  onSent,
}: {
  wallet: AomiAgentWallet;
  family: WalletFamily;
  network: AomiAgentWalletNetwork;
  picks: AssetPick[];
  rows: readonly WalletRow[];
  onClose: () => void;
  onSent: (handle: CommitHandle, stays?: string) => void;
}) {
  const aomi = useShellAomi();
  const refresh = useRefreshWallets();
  const own = rows.filter(
    (row) => row.linked && row.kind !== "agent" && row.family === family,
  );
  const [to, setTo] = useState<string | null>(own[0]?.address ?? null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Once the send exists, every retry approves or re-reads this one ref;
  // nothing ever creates a second send.
  const [ref, setRef] = useState<string | null>(null);
  const [stays, setStays] = useState<string>();
  // Read in the same click that made it, before the next render.
  const staying = useRef<string | undefined>(undefined);
  const handle = useRef<CommitHandle | null>(null);
  useEffect(() => () => handle.current?.close(), []);
  const done = (current: CommitHandle) => {
    handle.current = null;
    void refresh();
    onSent(current, staying.current);
  };
  // A chain that checks this wallet takes the send from its owner only.
  const { protection } = useProtection(aomi, wallet.id);
  const owned =
    protection &&
    protection !== "failed" &&
    protectedChains(protection).some((chain) =>
      family === "evm"
        ? chain === `eip155:${network.chain_id}`
        : familyOf(chain) === "svm",
    );
  const [toSign, setToSign] = useState<ReturnType<typeof ownerLeg>>();
  const owner = useOwnerSign(toSign?.commit, async () => {
    const current = handle.current;
    if (!current) return;
    await current.refresh();
    const leg = ownerLeg(current);
    if (leg.commit) setToSign(leg);
    else done(current);
    return leg.commit;
  });
  // The next one is signed once the one before it landed.
  const waits = Boolean(toSign?.waits);
  useEffect(() => {
    const current = handle.current;
    if (!waits || !current) return;
    return current.subscribe(() => setToSign(ownerLeg(current)));
  }, [waits]);
  const chosen = picks.filter((pick) => pick.checked);
  const destination = to ?? typed.trim();
  const valid = ADDRESS[family].test(destination);

  const create = async () => {
    try {
      const created = await aomi.account.wallets.withdrawAgentWallet(
        wallet.id,
        {
          family,
          ...(typeof network.chain_id === "number"
            ? { chain_id: network.chain_id }
            : {}),
          to: destination,
          assets: chosen.map((pick) => ({
            token: pick.token,
            amount: pick.max ? "max" : pick.amount,
          })),
        },
      );
      setRef(created.ref);
      staying.current = created.stays?.text;
      setStays(staying.current);
      return created.ref;
    } catch (cause) {
      // Refused before any commit existed: nothing was sent.
      setError(withdrawError(cause));
      return null;
    }
  };

  /** Sign `id` if it still waits; otherwise show where it is. */
  const settle = async (id: string) => {
    try {
      handle.current ??= await aomi.commits.get(id);
      const current = handle.current;
      if (current.view.state === "awaiting_approval") {
        const leg = ownerLeg(current);
        if (leg.commit) return setToSign(leg);
        await current.approve();
      }
      done(current);
    } catch {
      // The approve or the read may have landed anyway: never claim nothing
      // was sent; Try again re-reads and re-approves this same send.
      const state = await handle.current
        ?.refresh()
        .then((view) => view.state as string)
        .catch(() => undefined);
      if (state && state !== "awaiting_approval" && handle.current) {
        done(handle.current);
        return;
      }
      setError(
        state === "awaiting_approval"
          ? "The send is waiting for you. Try again to sign it."
          : "Couldn’t confirm the send. Try again to check it; it won’t be sent twice.",
      );
    }
  };

  /** Closed unsigned: the send is not left waiting for anyone. */
  const cancel = async () => {
    await handle.current?.reject().catch(() => undefined);
    void refresh();
    onClose();
  };

  const withdraw = async () => {
    setBusy(true);
    setError(null);
    const id = ref ?? (await create());
    if (id) await settle(id);
    setBusy(false);
  };

  return (
    <>
      <div className={sheetBody}>
        {/* Fixed once the send exists. */}
        <fieldset disabled={ref !== null} className="contents">
          <ListGroup role="radiogroup" aria-label="Destination">
            {own.map((row) => (
              <Choice
                key={row.key}
                checked={to === row.address}
                onSelect={() => setTo(row.address)}
                leading={
                  <BrandMark brand={walletName(row)} size={15} box={28} />
                }
                title={rowTitle(row).title}
                description={`${shortAddress(row.address)} · your sign-in wallet`}
              />
            ))}
            <Choice
              checked={to === null}
              onSelect={() => setTo(null)}
              title="Another address"
              description={`Paste an address on ${network.name}`}
            />
            {to === null ? (
              <div className="px-4 pb-3">
                <input
                  autoFocus
                  value={typed}
                  aria-label="Destination address"
                  aria-invalid={(typed.length > 0 && !valid) || undefined}
                  placeholder={family === "evm" ? "0x…" : "SVM address"}
                  onChange={(event) => setTyped(event.target.value)}
                  className={cn(fieldClass, "flex-1")}
                />
              </div>
            ) : null}
          </ListGroup>
        </fieldset>
        <ListGroup>
          <ListRow
            title={`${plural(chosen.length, "transfer")} on ${network.name}`}
            description={chosen
              .map((pick) => `${pick.max ? "all" : pick.amount} ${pick.symbol}`)
              .join(" + ")}
          />
          <ListRow
            title="Network fee"
            trailing={
              <span className="type-row text-aomi-muted font-normal">
                {paysOwnGas(network.chain_id) ? "From its ETH" : "Free"}
              </span>
            }
          />
        </ListGroup>
        {stays ? <Notice tone="neutral">{stays}</Notice> : null}
        {(owner?.error ?? error) ? (
          <Notice>{owner?.error ?? error}</Notice>
        ) : (owner?.note ?? owner?.status) ? (
          <Notice tone="neutral">{owner?.note ?? owner?.status}</Notice>
        ) : null}
      </div>
      {owner ? (
        <SheetFooter>
          <AomiButton onClick={() => void cancel()} disabled={owner.signing}>
            Cancel
          </AomiButton>
          {owner.switchTo && !owner.signing ? (
            <AomiButton
              variant="primary"
              disabled={owner.switchTo.disabled}
              onClick={owner.switchTo.onClick}
              title={owner.switchTo.title}
            >
              {owner.switchTo.label}
            </AomiButton>
          ) : (
            <AomiButton
              variant="primary"
              busy={owner.signing || waits}
              disabled={Boolean(owner.note)}
              onClick={() => void owner.sign()}
            >
              <SignerLogo brand={owner.brand} />
              {owner.signing || waits
                ? (waits ? STATES.confirming : STATES.signing).label
                : (owner.label ?? toSign?.label ?? "Sign transaction")}
            </AomiButton>
          )}
        </SheetFooter>
      ) : (
        <SheetFooter>
          <AomiButton onClick={onClose} disabled={busy}>
            Cancel
          </AomiButton>
          <AomiButton
            variant="primary"
            busy={busy}
            disabled={!valid && !ref}
            onClick={() => void withdraw()}
          >
            {owned ? null : <SignerLogo brand={AGENT_WALLET} />}
            {busy && !owned
              ? STATES.signing.label
              : ref
                ? "Try again"
                : owned
                  ? "Continue"
                  : "Sign transaction"}
          </AomiButton>
        </SheetFooter>
      )}
    </>
  );
}

function Choice({
  checked,
  onSelect,
  leading,
  title,
  description,
}: {
  checked: boolean;
  onSelect: () => void;
  leading?: ReactNode;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className="hover:bg-aomi-hover focus-visible:ring-aomi-ring flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
    >
      <CheckMark round checked={checked} />
      {leading}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="type-row truncate">{title}</span>
        <span className="type-address text-aomi-muted truncate">
          {description}
        </span>
      </span>
    </button>
  );
}

/** The approved send, followed until every transfer in it lands. */
function Sent({
  handle,
  stays,
  network,
  onClose,
}: {
  handle: CommitHandle;
  /** What of the wallet's ETH can't move with it. */
  stays?: string;
  network: AomiAgentWalletNetwork;
  onClose: () => void;
}) {
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useEffect(() => handle.subscribe(rerender), [handle]);
  useEffect(() => () => handle.close(), [handle]);
  const { done, confirmed, failed } = handle.settlement;
  const transfers = handle.batch;
  const sent = transfers.filter((view) => view.state === "confirmed").length;
  return (
    <>
      <SheetHeader
        title={
          (confirmed
            ? STATES.confirmed
            : done
              ? STATES.failed
              : commitSent(handle.view)
                ? STATES.confirming
                : STATES.signing
          ).label
        }
        description={
          confirmed
            ? `Sent on ${network.name}.`
            : done
              ? sent
                ? `${sent} of ${transfers.length} transfers were sent; the rest weren’t. Try again from the wallet’s menu.`
                : "Nothing more will be sent. Try again from the wallet’s menu."
              : `Aomi signs and sends it on ${network.name}.`
        }
        onClose={onClose}
      />
      <div
        data-commit-ref={handle.ref}
        data-commit-state={
          failed?.state ?? (done ? "confirmed" : handle.view.state)
        }
        className={cn(sheetBody, "items-center")}
      >
        {confirmed ? (
          <CheckCircleIcon className="text-aomi-success size-12" />
        ) : !done ? (
          <WaitingButton>
            {
              (commitSent(handle.view) ? STATES.confirming : STATES.signing)
                .label
            }
          </WaitingButton>
        ) : null}
        {stays && !(done && !confirmed) ? (
          <p className="type-meta text-aomi-muted text-center">{stays}</p>
        ) : null}
        {transfers.map((view, index) =>
          view.transaction_url ? (
            <a
              key={view.commit_id}
              href={view.transaction_url}
              target="_blank"
              rel="noreferrer"
              className="type-meta text-aomi-muted hover:text-aomi-fg underline underline-offset-2"
            >
              {transfers.length > 1
                ? `View transfer ${index + 1} on explorer`
                : "View on explorer"}{" "}
              <ArrowSquareOutIcon aria-hidden className="inline size-3" />
            </a>
          ) : null,
        )}
      </div>
      {done ? (
        <SheetFooter>
          <AomiButton variant="primary" onClick={onClose}>
            Done
          </AomiButton>
        </SheetFooter>
      ) : null}
    </>
  );
}
