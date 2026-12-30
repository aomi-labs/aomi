import type { ReactNode } from "react";
import { formatUsd, Notice } from "@aomi-labs/widget/controls";
import { useCredits } from "@/features/packages/hooks";
import { SettingsCard } from "./settings-card";

export const dollars = (microusd: number) => formatUsd(microusd / 1_000_000);

/** What pays for hosting, and what is owed. */
export function BalanceCard({ addFunds }: { addFunds: ReactNode }) {
  const credits = useCredits();
  const { data } = credits;
  return (
    <SettingsCard
      title="Balance"
      description="Pays for hosting your live agents"
      footer={
        <>
          $10 a month for each live agent
          {addFunds}
        </>
      }
    >
      {credits.error ? (
        <Notice onRetry={() => void credits.refetch()}>
          {credits.error.message}
        </Notice>
      ) : (
        <p className="type-amount">
          {data ? dollars(data.balance_microusd) : "–"}
        </p>
      )}
      {data && data.debt_microusd > 0 ? (
        <Notice className="mt-3">
          Pay {dollars(data.debt_microusd)} to restore new deployments and paid
          runs, then try the blocked work again.
        </Notice>
      ) : null}
    </SettingsCard>
  );
}
