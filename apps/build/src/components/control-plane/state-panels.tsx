import type { ReactNode } from "react";
import { EmptyState } from "@aomi-labs/widget/controls";

export function LoadingPanel({ label }: { label: string }) {
  return (
    <div className="text-aomi-muted flex min-h-[260px] items-center justify-center px-4 py-10 text-center type-row font-normal">
      {label}
    </div>
  );
}

export function ErrorPanel({ message }: { message: string }) {
  return (
    <div className="text-aomi-danger flex min-h-[260px] items-center justify-center px-4 py-10 text-center type-row font-normal">
      {message}
    </div>
  );
}

/** A page with nothing to show: the shared empty state. */
export function EmptyPanel({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <EmptyState
      className="min-h-[260px]"
      title={title}
      description={description}
      action={action}
    />
  );
}
