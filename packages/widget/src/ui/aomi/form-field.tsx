import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Every text field: grey, 40px, no outline; a red ring when it is wrong.
 * text-base (16px) below md: iOS zooms into smaller fields (allowed literal). */
export const fieldClass =
  "bg-aomi-surface-2 type-row max-md:text-base font-normal rounded-control text-aomi-fg placeholder:text-aomi-muted focus-visible:ring-aomi-ring aria-invalid:ring-aomi-danger w-full min-w-0 px-3 py-2.5 outline-none focus-visible:ring-2 aria-invalid:ring-1 disabled:opacity-50";

/** The text above a field. */
export const fieldLabel = "type-meta text-aomi-muted";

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
  // The hint and error stay outside the label: they are not the field's name.
  return (
    <div className={cn(fieldLabel, "flex min-w-0 flex-col gap-2")}>
      <label className="flex min-w-0 flex-col gap-2">
        <span className="break-words">{label}</span>
        {children}
      </label>
      {error ? (
        <span role="alert" className="text-aomi-danger">
          {error}
        </span>
      ) : (
        hint
      )}
    </div>
  );
}
