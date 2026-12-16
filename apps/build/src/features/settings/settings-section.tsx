import { notFound } from "@tanstack/react-router";
import { CaretRightIcon, CheckCircleIcon } from "@aomi-labs/widget/icons";
import { ListGroup, ListRow } from "@aomi-labs/widget/host-composition";
import { cn } from "@aomi-labs/widget";
import { UrlLink as Link } from "@/components/url-link";
import { PageHeader } from "@/components/control-plane/page";
import { useColorTheme } from "@/components/control-plane/color-theme-toggle";
import { saveColorTheme } from "@/lib/color-theme";
import { getSettingsSection } from "./settings-data";
import { SettingsBillingPanel } from "./settings-billing-panel";
import { SettingsGeneralPanel } from "./settings-general-panel";
import { SettingsSecretsPanel } from "./settings-secrets-panel";

function Appearance() {
  const theme = useColorTheme();
  return (
    <section aria-label="Theme" className="grid max-w-md grid-cols-2 gap-3">
      {(["light", "dark"] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={theme === mode}
          onClick={() => saveColorTheme(mode)}
          className="aomi-nav-row rounded-card border-aomi-border flex flex-col gap-3 border p-3"
        >
          <span
            aria-hidden
            className={cn(
              mode,
              "bg-aomi-bg border-aomi-border rounded-control flex h-20 w-full overflow-hidden border",
            )}
          >
            <span className="bg-aomi-well border-aomi-border w-1/4 border-r" />
            <span className="flex flex-1 flex-col gap-2 p-3">
              <span className="bg-aomi-fg h-1.5 w-1/2 rounded-full" />
              <span className="bg-aomi-surface h-1.5 rounded-full" />
              <span className="bg-aomi-surface h-1.5 w-2/3 rounded-full" />
            </span>
          </span>
          <span className="type-row flex w-full items-center justify-between">
            {mode === "light" ? "Light" : "Dark"}
            {theme === mode && <CheckCircleIcon className="size-4.5" />}
          </span>
        </button>
      ))}
    </section>
  );
}

function Destination({
  href,
  title,
  description,
}: {
  href: string;
  title: string;
  description: string;
}) {
  return (
    <Link
      href={href}
      className="hover:bg-aomi-hover block focus-visible:-outline-offset-2"
    >
      <ListRow
        title={title}
        description={description}
        trailing={<CaretRightIcon className="text-aomi-muted size-4" />}
      />
    </Link>
  );
}

function SectionContent({ slug }: { slug: string }) {
  switch (slug) {
    case "general":
      return <SettingsGeneralPanel />;
    case "appearance":
      return <Appearance />;
    case "secrets":
      return (
        <>
          <SettingsSecretsPanel />
          <ListGroup>
            <Destination
              href="/keys"
              title="Builder keys"
              description="Publish packages and agents"
            />
            <Destination
              href="/model-keys"
              title="Model keys"
              description="Manage provider keys and assignments"
            />
          </ListGroup>
        </>
      );
    case "billing":
      return <SettingsBillingPanel />;
    case "integrations":
      return (
        <ListGroup>
          <Destination
            href="/settings/general"
            title="GitHub"
            description="Review repository access"
          />
          <Destination
            href="/channels"
            title="Telegram"
            description="Manage connected bots"
          />
          <Destination
            href="/model-keys"
            title="Model keys"
            description="Manage provider keys and assignments"
          />
        </ListGroup>
      );
    case "channels":
      return (
        <ListGroup>
          <Destination
            href="/channels"
            title="Channels"
            description="Set up Telegram bots for your agents"
          />
        </ListGroup>
      );
    case "wallets":
      return (
        <>
          <p className="text-aomi-muted type-row font-normal">
            Agent wallet rules come from your repository. Manage personal
            wallets in Chat.
          </p>
          <ListGroup>
            <Destination
              href="/agents"
              title="Agents"
              description="Review wallet rules for each agent"
            />
          </ListGroup>
        </>
      );
    case "observability":
      return (
        <ListGroup>
          <Destination
            href="/operate/observability"
            title="Agent health"
            description="Review agent activity and errors"
          />
        </ListGroup>
      );
    default:
      return (
        <p className="text-aomi-muted type-row font-normal">
          This section is planned for a future release.
        </p>
      );
  }
}

export default function SettingsSectionPage({
  params,
}: {
  params: { section: string };
}) {
  const section = getSettingsSection(params.section);
  if (!section) throw notFound();
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader title={section.title} />
      <SectionContent slug={section.slug} />
    </div>
  );
}
