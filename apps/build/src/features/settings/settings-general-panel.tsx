import { useSyncExternalStore } from "react";
import {
  LaptopIcon,
  MoonIcon,
  PlusIcon,
  SunIcon,
} from "@aomi-labs/widget/icons";
import { aomiButton, Segmented } from "@aomi-labs/widget/controls";
import { UrlLink as Link } from "@/components/url-link";
import { useGitHubSession } from "@/components/control-plane/github-session-context";
import {
  readThemeChoice,
  saveColorTheme,
  subscribeColorTheme,
  type ThemeChoice,
} from "@/lib/color-theme";
import { BalanceCard } from "./balance-card";
import { SettingsCard } from "./settings-card";
import { SettingsGitHubAppPanel } from "./settings-github-app-panel";

const THEMES = [
  { value: "dark", label: "Dark", Icon: MoonIcon },
  { value: "light", label: "Light", Icon: SunIcon },
  { value: "system", label: "System", Icon: LaptopIcon },
] as const;

function Look() {
  const choice = useSyncExternalStore<ThemeChoice>(
    subscribeColorTheme,
    readThemeChoice,
    () => "system",
  );
  return (
    <SettingsCard title="Look" description="On this browser">
      <Segmented
        label="Theme"
        value={choice}
        onChange={saveColorTheme}
        options={THEMES.map(({ value, label, Icon }) => ({
          value,
          label: (
            <span className="flex items-center gap-1.5">
              <Icon className="size-3.5" aria-hidden />
              {label}
            </span>
          ),
        }))}
      />
    </SettingsCard>
  );
}

export function SettingsGeneralPanel() {
  const { account } = useGitHubSession();
  return (
    <>
      <SettingsGitHubAppPanel />
      <Look />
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
