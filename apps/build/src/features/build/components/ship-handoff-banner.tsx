import { Link } from "@tanstack/react-router";
import { DownloadSimpleIcon, PackageIcon } from "@aomi-labs/widget/icons";
import { aomiButton } from "@aomi-labs/widget/controls";

type ShipHandoffBannerProps = {
  archive: boolean;
  onDownload?: () => void;
};

/**
 * A preview offers a file list only.
 */
export function ShipHandoffBanner({
  archive,
  onDownload,
}: ShipHandoffBannerProps) {
  return (
    <div className="border-aomi-success-line bg-aomi-success-tint rounded-card mx-auto my-2 flex max-w-3xl flex-col gap-3 border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-aomi-fg type-meta font-medium">
          {archive ? "Source ready" : "Preview complete"}
        </p>
        <p className="text-aomi-muted type-meta">
          {archive
            ? "Download the source and use the CLI to publish."
            : "Start a real package in New when you’re ready."}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onDownload}
          className="border-aomi-border text-aomi-fg hover:bg-aomi-hover rounded-control type-control inline-flex h-8 items-center gap-1.5 border px-3 font-medium"
        >
          <DownloadSimpleIcon className="size-3.5" />
          {archive ? "Download code" : "Download file list"}
        </button>
        <Link to="/new" className={aomiButton({ variant: "primary" })}>
          <PackageIcon className="size-3.5" />
          New package
        </Link>
      </div>
    </div>
  );
}
