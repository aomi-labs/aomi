"use client";

import {
  shortAddress,
  type AomiAgentWallet,
  type AomiTradingWallet,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { CaretRightIcon, LinkBreakIcon } from "@/icons/ui-icons";
import { PackageMark, markUrl } from "@/icons/package-mark";
import { connectionsQuery } from "@/account/account-queries";
import { useShellAomi } from "@/account/transport";
import { useAccessWrite } from "@/account/connections/use-access-write";
import { AskModeSelect } from "@/account/connections/wallet-view";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { ActionRow } from "@/ui/aomi/action-row";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { SheetHeader, SheetAlert } from "@/wallet/picker/sheet-parts";
import { useConfirmDialog } from "@/ui/aomi/confirm-dialog";

function TradingMark({ trading }: { trading: AomiTradingWallet }) {
  return (
    <PackageMark
      iconUrl={markUrl("package:" + trading.package)}
      className="size-7"
    />
  );
}

function status(trading: AomiTradingWallet, paused: boolean) {
  if (trading.status === "revoked") return "Revoked";
  if (trading.status === "disabled") return "Revocation pending";
  if (trading.expires_at_ms <= Date.now()) return "Expired";
  if (paused) return "Paused";
  return trading.status === "active" ? "Connected" : "Setup pending";
}

function recovery(trading: AomiTradingWallet) {
  const test = trading.network === "testnet";
  return trading.package === "aomi/lighter"
    ? test
      ? "https://testnet.app.lighter.xyz"
      : "https://app.lighter.xyz"
    : test
      ? "https://app.hyperliquid-testnet.xyz/API"
      : "https://app.hyperliquid.xyz/API";
}

type WalletProps = {
  wallet: AomiAgentWallet;
  trading: AomiTradingWallet;
  paused: boolean;
};

export function TradingWalletRow({
  wallet,
  trading,
  paused,
  onOpen,
}: WalletProps & { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-agent-wallet={wallet.id}
      className="border-aomi-border hover:bg-aomi-hover focus-visible:ring-aomi-ring flex min-h-14 w-full items-center gap-3 border-t px-3.5 py-3 text-left outline-none focus-visible:ring-2"
    >
      <TradingMark trading={trading} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="type-row truncate">
          {wallet.name}
          {trading.network === "testnet" ? " · Testnet" : ""}
        </span>
        <span className="text-aomi-muted type-meta truncate">
          Trading for {shortAddress(trading.owner)}
        </span>
      </span>
      <span className="type-meta text-aomi-muted">
        {status(trading, paused)}
      </span>
      <CaretRightIcon className="text-aomi-muted size-4" aria-hidden />
    </button>
  );
}

export function TradingWalletManage({
  wallet,
  trading,
  paused,
  pending,
  onClose,
  onDisconnect,
}: WalletProps & {
  pending: boolean;
  onClose: () => void;
  onDisconnect: () => void;
}) {
  const aomi = useShellAomi();
  const connections = useDisplayQuery(connectionsQuery(aomi));
  const activity = useDisplayQuery({
    resource: "account-wallets",
    parameters: ["trading-exposure", wallet.id],
    staleTime: 0,
    fetcher: (signal) =>
      aomi.account.wallets.tradingExposure(wallet.id, { signal }),
  });
  const exposure =
    activity.isFetching || activity.isError ? undefined : activity.data;
  const portal = connections.data?.connections.find((c) => c.kind === "portal");
  const { write, error, saving, dialog } = useAccessWrite();
  const { confirm, dialog: disconnectDialog } = useConfirmDialog();
  const mode =
    saving.portal?.find((w) => w.id === wallet.id)?.ask_mode ??
    wallet.connections.find((c) => c.key === "portal")?.ask_mode ??
    "ask_client";
  const disabled = trading.status === "disabled";
  const revoked = trading.status === "revoked";
  const expiry = new Date(trading.expires_at_ms);
  const key = trading.key_address;
  const disconnect = async () => {
    if (
      await confirm({
        title: "Disconnect " + wallet.name + "?",
        description:
          "Aomi will stop signing immediately. Revoke the key at the venue to finish disconnecting. Existing orders and positions remain open.",
        confirmLabel: "Disconnect",
        tone: "danger",
      })
    )
      onDisconnect();
  };
  return (
    <SheetStack depth={0} onClose={onClose}>
      <SheetHeader
        leading={<TradingMark trading={trading} />}
        title={wallet.name}
        description={
          "Trading for " + shortAddress(trading.owner) + " · " + trading.network
        }
        onClose={onClose}
      />
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-5">
        {error && <SheetAlert>{error}</SheetAlert>}
        <ListGroup>
          <ListRow
            title="Trading key"
            description={status(trading, paused)}
            trailing={
              key && (
                <span className="type-address text-aomi-muted" title={key}>
                  {shortAddress(key)}
                </span>
              )
            }
          />
          <ListRow title="Owner" description={trading.owner} descriptionMono />
          <ListRow
            title={expiry.getTime() <= Date.now() ? "Expired" : "Expires"}
            description={expiry.toLocaleString()}
          />
          {trading.account !== null && (
            <ListRow
              title={"Account " + trading.account}
              description={
                "Key slot " +
                trading.slot +
                (trading.markets.length
                  ? " · " +
                    (exposure?.allowed_markets.join(", ") ||
                      "Market IDs " + trading.markets.join(", "))
                  : "")
              }
            />
          )}
          <ListRow
            title="Open orders"
            description={
              exposure
                ? exposure.open_orders +
                  " open" +
                  (exposure.pending_orders
                    ? " · " + exposure.pending_orders + " pending"
                    : "")
                : activity.isError
                  ? "Unavailable. Check the venue."
                  : "Checking the venue…"
            }
          />
          {exposure && (
            <ListRow
              title="Positions"
              description={
                exposure.positions.length
                  ? exposure.positions.map((p) => (
                      <span className="block" key={p.market}>
                        {p.size} {p.market} {p.side}
                      </span>
                    ))
                  : "No open positions"
              }
            />
          )}
          {!disabled && !revoked && (
            <ListRow
              title="Trade approvals"
              description="In Aomi"
              trailing={
                <AskModeSelect
                  wallet={wallet.name}
                  client="Aomi"
                  portal
                  askOnly={trading.ask_only || portal?.ask_only === true}
                  askMode={mode}
                  disabled={
                    paused ||
                    !portal ||
                    pending ||
                    Boolean(saving.portal) ||
                    trading.status !== "active" ||
                    expiry.getTime() <= Date.now()
                  }
                  onChange={(next) => {
                    if (portal) void write(portal, wallet, next, "Aomi");
                  }}
                />
              }
            />
          )}
        </ListGroup>
        <p className="type-meta text-aomi-muted">
          {disabled
            ? "Disabled in Aomi. Revoke this key at the venue or ask Aomi to finish disconnecting. Open orders and positions remain active."
            : revoked
              ? "Venue revocation confirmed. Check the venue for remaining orders and positions."
              : "This key can place and cancel trades. Only the owner can fund or withdraw. Instant skips trade approvals. You can lose the account’s margin."}
        </p>
        <a
          className="type-row text-aomi-accent-strong hover:underline"
          href={recovery(trading)}
          target="_blank"
          rel="noopener noreferrer"
        >
          Check orders and access on {wallet.name} ↗
        </a>
        {!disabled && !revoked && (
          <ListGroup>
            <ActionRow
              icon={LinkBreakIcon}
              label="Disconnect"
              disabled={pending}
              danger
              onClick={() => void disconnect()}
            />
          </ListGroup>
        )}
      </div>
      {dialog}
      {disconnectDialog}
    </SheetStack>
  );
}
