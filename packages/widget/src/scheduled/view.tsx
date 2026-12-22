"use client";

import { useContext } from "react";
import type { WorkflowsTab } from "@/frame/navigation";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { AomiButton } from "@/ui/aomi/button";
import { ScheduledContext } from "./frame";
import { Hub } from "./hub";
import { LoadState } from "./load-state";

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

export function ScheduledView({
  tab,
  id,
}: {
  tab?: WorkflowsTab;
  id?: string;
}) {
  const { viewer, restoring } = useContext(ScheduledContext)!;
  return (
    <div className="text-aomi-fg @container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[920px] flex-col gap-5 p-4 @lg:p-8">
        {viewer ? (
          <Hub key={viewer} owner={viewer} tab={tab ?? "saved"} id={id} />
        ) : (
          <>
            <h2 className="type-title-page">Workflows</h2>
            {restoring ? <LoadState what="your workflows" /> : <SignInPrompt />}
          </>
        )}
      </div>
    </div>
  );
}
