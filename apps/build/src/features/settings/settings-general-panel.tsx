import { PlusIcon } from "@aomi-labs/widget/icons";
import { aomiButton } from "@aomi-labs/widget/controls";
import { UrlLink as Link } from "@/components/url-link";
import { useGitHubSession } from "@/components/control-plane/github-session-context";
import { BalanceCard } from "./balance-card";
import { SettingsGitHubAppPanel } from "./settings-github-app-panel";

export function SettingsGeneralPanel() {
  const { account } = useGitHubSession();
  return (
    <>
      <SettingsGitHubAppPanel />
      {account.signedIn ? (
        <BalanceCard
          addFunds={
            <Link
              href="/settings/billing"
              className={aomiButton({ variant: "primary", size: "sm" })}
            >
              <PlusIcon aria-hidden />
              Add funds
            </Link>
          }
        />
      ) : null}
    </>
  );
}
