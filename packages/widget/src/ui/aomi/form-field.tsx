import type { ReactNode } from "react";

export const fieldClass =
  "bg-aomi-surface-2 type-row rounded-control text-aomi-fg focus-visible:ring-aomi-ring w-full min-w-0 px-3 py-2.5 outline-none focus-visible:ring-2";

export function FormField({
  label,
  children,
  hint,
  error,
}: {
  label: string;
  children: ReactNode;
  hint?: ReactNode;
  error?: string;
}) {
  return (
    <label className="type-meta text-aomi-muted flex min-w-0 flex-col gap-1.5">
      <span className="break-words">{label}</span>
      {children}
      {error ? (
        <span role="alert" className="text-aomi-danger">
          {error}
        </span>
      ) : (
        hint
      )}
    </label>
  );
}
