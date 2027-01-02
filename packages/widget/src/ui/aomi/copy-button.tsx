"use client";

import { useEffect, useState } from "react";
import { CheckIcon, CopyIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "./button";

const swap =
  "ease-aomi duration-base col-start-1 row-start-1 transition-[scale,opacity] motion-reduce:transition-none";

/** The copy sign that turns into a green check. */
export const CopiedIcon = ({ copied }: { copied: boolean }) => (
  <span aria-hidden className="grid">
    <CopyIcon className={cn(swap, copied && "scale-50 opacity-0")} />
    <CheckIcon
      className={cn(swap, "text-aomi-success", !copied && "scale-50 opacity-0")}
    />
  </span>
);

/** Runs `copy`, and says so for 1.5 s. */
export function useCopied() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const run = (copy: Promise<void>) =>
    void copy.then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return [copied, run] as const;
}

/** Copies `value`, and shows a check for 1.5 s. */
export function CopyButton({
  value,
  label,
  className,
}: {
  value: string;
  label: string;
  className?: string;
}) {
  const [copied, run] = useCopied();
  return (
    <AomiButton
      variant="ghost"
      size="icon-sm"
      aria-label={copied ? "Copied" : label}
      title={value.includes("\n") ? label : value}
      className={className}
      onClick={(event) => {
        event.stopPropagation();
        run(navigator.clipboard.writeText(value));
      }}
    >
      <CopiedIcon copied={copied} />
    </AomiButton>
  );
}
