import { useCallback, useEffect, useMemo, useState } from "react";
import { Aomi, type CreditLedger } from "@aomi-labs/client";
import type { OperateStatementResult } from "@aomi-labs/deploy";
import { useQueryClient } from "@tanstack/react-query";
import { operateFetch } from "@/features/operate/client";
import { CreditCheckoutDialog } from "@aomi-labs/widget/checkout";
import {
  createWalletClient,
  custom,
  type Address,
  type EIP1193Provider,
} from "viem";
import {
  AomiButton,
  EmptyState,
  formatDate,
  formatDateTime,
  formatUsd,
  Notice,
  plural,
  SkeletonRow,
} from "@aomi-labs/widget/controls";
import { ListRow } from "@aomi-labs/widget/host-composition";
import { PlusIcon } from "@aomi-labs/widget/icons";
import { keys } from "@/features/packages/hooks";
import { Card, More } from "@/features/packages/ui";
import { BalanceCard, dollars } from "./balance-card";

/** `payment_topup` → "Payment topup". */
const sentence = (kind: string) => {
  const words = kind.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function SettingsBillingPanel() {
  const credits = useMemo(
    () => new Aomi({ baseUrl: "", guest: false }).builder.credits,
    [],
  );
  const [ledger, setLedger] = useState<CreditLedger | null>(null);
  const [statement, setStatement] = useState<Pick<
    OperateStatementResult,
    "charges" | "range"
  > | null>(null);
  const [statementError, setStatementError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [identity, setIdentity] = useState<{
    status: "connected" | "disconnected";
    isConnected: boolean;
    address?: Address;
    chainId?: number;
  }>({ status: "disconnected", isConnected: false });
  const provider = () => {
    const value = (window as Window & { ethereum?: EIP1193Provider }).ethereum;
    if (!value)
      throw new Error(
        "Open this page in a browser with an EVM wallet installed.",
      );
    return value;
  };
  const queryClient = useQueryClient();
  const loadLedger = useCallback(
    () =>
      credits.ledger().then(
        (next) => {
          setLedger(next);
          setError(null);
        },
        (failure: Error) => setError(failure.message),
      ),
    [credits],
  );
  // The balance is one shared read, so the shell's debt banner clears once
  // funding lands.
  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.credits }),
      loadLedger(),
    ]);
  }, [loadLedger, queryClient]);
  useEffect(() => {
    void operateFetch<{
      statement: Pick<
        OperateStatementResult,
        "available" | "charges" | "range"
      >;
    }>("usage")
      .then(({ statement }) =>
        statement.available
          ? setStatement(statement)
          : setStatementError("Your statement could not be read."),
      )
      .catch((e: Error) => setStatementError(e.message));
  }, []);
  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);
  useEffect(() => {
    const ethereum = (window as Window & { ethereum?: EIP1193Provider })
      .ethereum;
    if (!ethereum) return;
    const update = async () => {
      const accounts = await ethereum.request({ method: "eth_accounts" });
      const chainId = Number(await ethereum.request({ method: "eth_chainId" }));
      setIdentity({
        status: accounts.length ? "connected" : "disconnected",
        isConnected: accounts.length > 0,
        address: accounts[0],
        chainId,
      });
    };
    void update().catch(() => undefined);
    ethereum.on("accountsChanged", update);
    ethereum.on("chainChanged", update);
    return () => {
      ethereum.removeListener("accountsChanged", update);
      ethereum.removeListener("chainChanged", update);
    };
  }, []);
  return (
    <div className="flex flex-col gap-7">
      <BalanceCard
        addFunds={
          <AomiButton size="sm" variant="primary" onClick={() => setOpen(true)}>
            <PlusIcon aria-hidden />
            Add funds
          </AomiButton>
        }
      />
      <Card
        title="Charges"
        action={<More href="/operate/usage">Usage and statements</More>}
        footer={
          statement?.range
            ? `${formatDate(statement.range.fromDate)} – ${formatDate(statement.range.toDate)}`
            : undefined
        }
      >
        {statementError ? (
          <Notice className="m-3">{statementError}</Notice>
        ) : !statement ? (
          <SkeletonRow />
        ) : statement.charges.length ? (
          statement.charges.map((charge) => (
            <ListRow
              key={`${charge.agentId}:${charge.agent}:${charge.item}`}
              title={sentence(charge.item)}
              description={`${charge.agent} · ${plural(charge.events, "charge")}`}
              trailing={
                <span className="type-row tabular-nums">
                  {formatUsd(charge.amount)}
                </span>
              }
            />
          ))
        ) : (
          <EmptyState compact title="No charges in this period" />
        )}
      </Card>
      <Card title="Money in and out">
        {error ? (
          <Notice className="m-3" onRetry={() => void loadLedger()}>
            {error}
          </Notice>
        ) : !ledger ? (
          <SkeletonRow />
        ) : ledger.entries.length ? (
          ledger.entries.map((entry) => (
            <ListRow
              key={entry.id}
              title={sentence(entry.entry_kind)}
              description={formatDateTime(entry.created_at)}
              trailing={
                <span className="type-row tabular-nums">
                  {dollars(entry.amount_microusd)}
                </span>
              }
            />
          ))
        ) : (
          <EmptyState
            compact
            title="Nothing yet"
            description="Money you add and spend shows up here"
          />
        )}
      </Card>
      <CreditCheckoutDialog
        open={open}
        onClose={() => setOpen(false)}
        onSuccess={refresh}
        credits={credits}
        wallet={{
          identity,
          connect: async () => {
            const ethereum = provider();
            const accounts = await ethereum.request({
              method: "eth_requestAccounts",
            });
            const chainId = Number(
              await ethereum.request({ method: "eth_chainId" }),
            );
            setIdentity({
              status: "connected",
              isConnected: true,
              address: accounts[0],
              chainId,
            });
          },
          switchChain: async (chainId) => {
            await provider().request({
              method: "wallet_switchEthereumChain",
              params: [{ chainId: `0x${chainId.toString(16)}` }],
            });
            setIdentity((current) => ({ ...current, chainId }));
          },
          signTypedData: async ({ typed_data }) => {
            if (!identity.address)
              throw new Error("Connect your wallet first.");
            if (
              !typed_data?.types ||
              !typed_data.primaryType ||
              !typed_data.message
            )
              throw new Error("Invalid payment authorization.");
            const signature = await createWalletClient({
              transport: custom(provider()),
              account: identity.address,
            }).signTypedData({
              types: typed_data.types,
              primaryType: typed_data.primaryType,
              message: typed_data.message,
              domain: {
                ...typed_data.domain,
                chainId:
                  typed_data.domain?.chainId === undefined
                    ? undefined
                    : Number(typed_data.domain.chainId),
                verifyingContract: typed_data.domain?.verifyingContract as
                  | Address
                  | undefined,
              },
            });
            return { signature };
          },
        }}
      />
    </div>
  );
}
