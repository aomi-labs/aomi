import type { ReactNode } from "react";
import { cn } from "@aomi-labs/widget";
import { LoadingRows } from "@aomi-labs/widget/controls";

/** The page frame under the top bar: 1120px column, 32px gutters, 28px gaps.
 * What is inside fits itself to this width (`@3xl` is two columns). */
export const pageFrame =
  "@container mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-4 pt-5 pb-14 sm:gap-7 sm:px-8 sm:pt-8";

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
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div
        className={cn(
          "flex min-w-0 items-center gap-4",
          description && "flex-[1_1_480px]",
        )}
      >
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
