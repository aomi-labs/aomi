import { Link } from "@tanstack/react-router";
import {
  DownloadSimpleIcon,
  PackageIcon,
  RocketIcon,
} from "@aomi-labs/widget/icons";
import { aomiButton } from "@aomi-labs/widget/controls";

type ShipHandoffBannerProps = {
  onDownload?: () => void;
};

/**
 * End-of-run handoff → manage path (Projects), never /deploy/[id].
 */
export function ShipHandoffBanner({ onDownload }: ShipHandoffBannerProps) {
  return (
    <div className="border-aomi-success-line bg-aomi-success-tint mx-auto my-2 flex max-w-3xl flex-col gap-3 rounded-card border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-aomi-fg type-meta font-medium">Ready to ship</p>
        <p className="text-aomi-muted type-meta">
          Download your files, or open Projects to manage deploy.
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onDownload}
          className="border-aomi-border text-aomi-fg hover:bg-aomi-hover inline-flex h-8 items-center gap-1.5 rounded-control border px-3 type-control font-medium"
        >
          <DownloadSimpleIcon className="size-3.5" />
          Download code
        </button>
        <Link
          to="/packages"
          className={aomiButton({ variant: "primary" })}
        >
          <PackageIcon className="size-3.5" />
          Open Packages
        </Link>
        <span
          className="text-aomi-muted inline-flex h-8 items-center gap-1.5 rounded-control border border-dashed px-3 type-label"
          title="Coming when GitHub create-repo is connected"
        >
          <RocketIcon className="size-3.5" />
          GitHub init · soon
        </span>
      </div>
    </div>
  );
}
