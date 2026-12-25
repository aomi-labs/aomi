import type { ReactNode } from "react";
import { LoadingRows } from "@aomi-labs/widget/controls";

/** The page frame under the top bar: 1080px column, 32px gutters, 24px gaps. */
export const pageFrame =
  "mx-auto flex w-full max-w-[1080px] flex-col gap-6 px-4 pb-16 pt-8 sm:px-8";

/** The page title: `type-title-page` (24), the full-page size. Every page
 * gets it through `PageHeader`. */
export const pageTitle = "text-aomi-fg type-title-page";

/**
 * The one header block on every Build page: an optional leading mark (a
 * package tile, an agent mark, a back link), the title with optional pills,
 * an optional muted description under it, and actions at the right.
 */
export function PageHeader({
  title,
  leading,
  badges,
  description,
  actions,
}: {
  title: ReactNode;
  leading?: ReactNode;
  badges?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-[1_1_480px] items-start gap-3.5">
        {leading}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className={pageTitle}>{title}</h1>
            {badges}
          </div>
          {description ? (
            <div className="text-aomi-muted flex flex-col gap-1 type-row font-normal">
              {description}
            </div>
          ) : null}
        </div>
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}

/** A Build page before its data. */
export const LoadingPage = ({ label }: { label: string }) => (
  <LoadingRows label={label} header rows={6} className={pageFrame} />
);
