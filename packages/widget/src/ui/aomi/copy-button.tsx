"use client";

import { useEffect, useState } from "react";
import { CheckIcon, CopyIcon } from "@/icons/ui-icons";
import { AomiButton } from "./button";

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
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <AomiButton
      variant="ghost"
      size="icon-sm"
      aria-label={copied ? "Copied" : label}
      title={value.includes("\n") ? label : value}
      className={className}
      onClick={(event) => {
        event.stopPropagation();
        void navigator.clipboard.writeText(value).then(
          () => setCopied(true),
          () => undefined,
        );
      }}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </AomiButton>
  );
}
