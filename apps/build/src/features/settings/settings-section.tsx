import { UrlLink as Link } from "@/components/url-link";
import { notFound } from "@tanstack/react-router";

import { getSettingsSection, settingsSections } from "./settings-data";
import { SettingsBillingPanel } from "./settings-billing-panel";
import { SettingsGeneralPanel } from "./settings-general-panel";
import { SettingsSecretsPanel } from "./settings-secrets-panel";
import { PageHeader } from "@/components/control-plane/page";
import { aomiButton } from "@aomi-labs/widget/controls";

export default function SettingsSectionPage({
  params,
}: {
  params: { section: string };
}) {
  const { section: slug } = params;
  const section = getSettingsSection(slug);
  if (!section) throw notFound();

  return (
    <div
      className={`flex flex-col ${slug === "general" ? "max-w-4xl gap-10" : "max-w-3xl gap-6"}`}
    >
      <PageHeader
        title={section.title}
        description={<p className="max-w-2xl">{section.description}</p>}
      />

      {slug === "general" ? (
        <SettingsGeneralPanel />
      ) : slug === "secrets" ? (
        <SettingsSecretsPanel />
      ) : slug === "billing" ? (
        <SettingsBillingPanel />
      ) : (
        <section className="border-aomi-border bg-aomi-raised rounded-card border p-4">
          <div className="text-aomi-fg type-row font-normal">
            {section.status === "soon" ? "Coming soon" : "Current state"}
          </div>
          <p className="text-aomi-muted mt-2 type-meta">{section.detail}</p>
          {section.actionHref ? (
            <Link
              href={section.actionHref}
              className={`${aomiButton({ variant: "primary" })} mt-4`}
            >
              {section.actionLabel}
            </Link>
          ) : null}
        </section>
      )}
    </div>
  );
}
