import { UrlLink as Link } from "@/components/url-link";
import { ArrowRightIcon } from "@aomi-labs/widget/icons";
import { aomiButton } from "@aomi-labs/widget/controls";

/** Secrets belong to a package: they are set on its page, under Secrets. */
export function SettingsSecretsPanel() {
  return (
    <div className="border-aomi-border bg-aomi-raised rounded-card border p-4">
      <div className="text-aomi-fg type-row font-normal">Package secrets</div>
      <p className="text-aomi-muted mt-2 type-meta">
        The secrets a package&apos;s tools need are declared in its aomi.toml
        and set on the package page, under Secrets.
      </p>
      <Link
        href="/packages"
        className={`${aomiButton({ variant: "primary" })} mt-4`}
      >
        Open Packages
        <ArrowRightIcon className="size-3.5" aria-hidden />
      </Link>
    </div>
  );
}
