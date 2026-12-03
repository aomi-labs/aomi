import { SettingsCard } from "./settings-card";
import { settingsSections } from "./settings-data";
import { PageHeader } from "@/components/control-plane/page";

export default function SettingsPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Settings"
        description={
          <p>
            Account controls for this GitHub session. Live sections work today;
            others stay listed as Soon.
          </p>
        }
      />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {settingsSections.map((section) => (
          <SettingsCard key={section.slug} section={section} />
        ))}
      </section>
    </div>
  );
}
