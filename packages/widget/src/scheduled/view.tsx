"use client";

import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { AomiButton } from "@/ui/aomi/button";
import type { ScheduledViewProps } from "./frame";
import { Hub } from "./hub";

function SignInPrompt() {
  const { openPicker } = useWalletPicker();
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-aomi-muted type-row">
        Sign in to manage your private workflows, schedules and runs.
      </p>
      <AomiButton onClick={() => openPicker()}>Sign in</AomiButton>
    </div>
  );
}

export function ScheduledView(page: ScheduledViewProps) {
  return (
    <div className="text-aomi-fg @container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[920px] flex-col gap-5 p-4 @lg:p-8">
        {page.signedIn ? (
          <Hub key={page.owner} page={page} />
        ) : (
          <>
            <h2 className="type-title-page">Workflows</h2>
            <SignInPrompt />
          </>
        )}
      </div>
    </div>
  );
}
