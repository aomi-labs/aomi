import type { ReactNode } from "react";

export const pageLayout =
  "mx-auto flex w-full max-w-[60rem] flex-col gap-6 px-4 pb-16 pt-6 @3xl:px-8 @3xl:pt-8";

/** A page's name over its content, with the page's own buttons. */
export function PageTitle({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="-mb-2 flex min-h-9 items-center justify-between gap-3">
      <h1 className="type-display">{title}</h1>
      {children ? (
        <div className="flex shrink-0 items-center gap-1">{children}</div>
      ) : null}
    </div>
  );
}
