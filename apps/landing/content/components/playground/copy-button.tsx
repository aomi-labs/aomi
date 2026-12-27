"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { AomiButton } from "@aomi-labs/widget/controls";

type CopyButtonProps = {
  value: string;
  label?: string;
};

export function CopyButton({ value, label = "Copy" }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(timer);
  }, [copied]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch (error) {
      console.error("Copy failed:", error);
    }
  };

  return (
    <AomiButton
      size="sm"
      variant="ghost"
      onClick={handleCopy}
      aria-live="polite"
    >
      {copied ? <Check /> : <Copy />}
      {copied ? "Copied" : label}
    </AomiButton>
  );
}
