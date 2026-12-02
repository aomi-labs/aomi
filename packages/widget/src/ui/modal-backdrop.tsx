import { cn } from "@/lib/cn";
import type { ButtonHTMLAttributes } from "react";

export function ModalBackdrop({
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      data-slot="modal-backdrop"
      className={cn(
        "absolute inset-0 cursor-default bg-aomi-backdrop backdrop-blur-aomi",
        className,
      )}
      {...props}
    />
  );
}
