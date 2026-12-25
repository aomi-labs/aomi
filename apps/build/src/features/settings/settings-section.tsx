import { notFound } from "@tanstack/react-router";
import { PlanetIcon } from "@aomi-labs/widget/icons";
import { ListGroup, ListRow } from "@aomi-labs/widget/host-composition";
import { RowCaret } from "@aomi-labs/widget/controls";
import { UrlLink as Link } from "@/components/url-link";
import { Tile } from "@/features/packages/ui";
import { SettingsBillingPanel } from "./settings-billing-panel";
import { SettingsCard } from "./settings-card";
import { SettingsGeneralPanel } from "./settings-general-panel";

/** Build holds no wallet of its own; this says where each kind lives. */
const Wallets = () => (
  <SettingsCard
    title="Agent wallets"
    description="Their rules come from each agent’s repo"
    footer="Your own wallets are in Chat"
  >
    <ListGroup>
      <Link
        href="/agents"
        className="hover:bg-aomi-hover block transition-colors focus-visible:-outline-offset-2"
      >
        <ListRow
          leading={
            <Tile>
              <PlanetIcon />
            </Tile>
          }
          title="Agents"
          description="See the wallet rules of each one"
          trailing={<RowCaret />}
        />
      </Link>
    </ListGroup>
  </SettingsCard>
);

const PANELS: Record<string, () => React.ReactNode> = {
  general: SettingsGeneralPanel,
  billing: SettingsBillingPanel,
  wallets: Wallets,
};

export default function SettingsSectionPage({
  params,
}: {
  params: { section: string };
}) {
  const Panel = PANELS[params.section];
  if (!Panel) throw notFound();
  return <Panel />;
}
