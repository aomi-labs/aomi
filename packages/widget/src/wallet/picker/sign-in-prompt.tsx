"use client";

import type { ReactNode } from "react";
import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { useWalletPicker } from "./wallet-picker-context";

/** What a page of the account's own things shows a guest. */
export function SignInPrompt({
  icon,
  title,
}: {
  icon: ReactNode;
  title: string;
}) {
  const { openPicker } = useWalletPicker();
  return (
    <EmptyState
      icon={icon}
      title={title}
      action={
        <AomiButton variant="primary" onClick={() => openPicker()}>
          Sign in
        </AomiButton>
      }
    />
  );
}
