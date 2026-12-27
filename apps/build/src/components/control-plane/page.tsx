import type { ReactNode } from "react";
import { cn } from "@aomi-labs/widget";
import { LoadingRows } from "@aomi-labs/widget/controls";

/** The page frame under the top bar: 1120px column, 32px gutters, 28px gaps.
 * What is inside fits itself to this width (`@3xl` is two columns). */
export const pageFrame =
  "@container mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-4 pt-5 pb-14 sm:gap-7 sm:px-8 sm:pt-8";

/** The title of one package, agent or run: `type-title-page` (24). A page the
 * sidebar names has its title in the top bar instead. */
export const pageTitle = "text-aomi-fg type-title-page";

/**
 * What a Build page starts with: for one package or agent its mark, title and
 * pills; on a page the sidebar names, only a line about it and its actions.
 */
export function PageHeader({
  title,
  leading,
  badges,
  description,
  actions,
}: {
  title?: ReactNode;
  leading?: ReactNode;
  badges?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header
      className={cn(
        "flex items-center justify-between gap-x-4 gap-y-3",
        // A note alone keeps its button beside it on a phone.
        title && "flex-wrap",
      )}
    >
      <div
        className={cn(
          "flex min-w-0 items-center gap-4",
          description && (title ? "flex-[1_1_480px]" : "flex-1"),
        )}
      >
        {leading}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {title ? (
            <div className="flex flex-wrap items-center gap-2">
              <h1 className={pageTitle}>{title}</h1>
              {badges}
            </div>
          ) : null}
          {description ? (
            <div className="text-aomi-muted type-row flex flex-col gap-1 font-normal">
              {description}
            </div>
          ) : null}
        </div>
      </div>
      {actions ? (
        <div
          className={cn(
            "flex flex-wrap items-center gap-2",
            !title && "shrink-0",
          )}
        >
          {actions}
        </div>
      ) : null}
    </header>
  );
}

/** A Build page before its data. */
export const LoadingPage = ({ label }: { label: string }) => (
  <LoadingRows label={label} header rows={6} className={pageFrame} />
);
