import type { ReactNode } from "react";

/** One setting: what it is, its control, and a foot with the next step. */
export function SettingsCard({
  id,
  title,
  description,
  action,
  children,
  footer,
}: {
  id?: string;
  title: string;
  description: ReactNode;
  /** At the head's end. */
  action?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className="border-aomi-border bg-aomi-raised rounded-card scroll-mt-24 overflow-hidden border"
    >
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="type-section">{title}</h2>
            <p className="type-meta text-aomi-muted mt-0.5">{description}</p>
          </div>
          {action}
        </div>
        <div className="mt-4">{children}</div>
      </div>
      {footer ? (
        <div className="bg-aomi-bg border-aomi-border type-meta text-aomi-muted flex min-h-[52px] items-center justify-between gap-3 border-t px-5 py-2.5">
          {footer}
        </div>
      ) : null}
    </section>
  );
}
