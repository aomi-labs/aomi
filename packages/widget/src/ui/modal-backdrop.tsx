import { cn } from "@/lib/cn";
import { dimIn } from "@/ui/aomi/motion";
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
        "bg-aomi-backdrop backdrop-blur-aomi absolute inset-0 cursor-default",
        dimIn,
        className,
      )}
      {...props}
    />
  );
}
