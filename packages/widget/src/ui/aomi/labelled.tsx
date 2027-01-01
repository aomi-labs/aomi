import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { fieldLabel } from "./form-field";

/** A label over a control or a list, with what belongs to it at the right. */
export const Field = ({
  label,
  side,
  children,
}: {
  label: string;
  side?: ReactNode;
  children: ReactNode;
}) => (
  <div className="flex min-w-0 shrink-0 flex-col gap-2">
    <span
      className={cn(fieldLabel, "flex h-5 items-center justify-between gap-3")}
    >
      <span>{label}</span>
      {side ? <span className="min-w-0">{side}</span> : null}
    </span>
    {children}
  </div>
);
