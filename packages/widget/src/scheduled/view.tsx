"use client";

import { useContext } from "react";
import type { WorkflowsTab } from "@/frame/navigation";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { FlowArrowIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { pageLayout } from "@/ui/aomi/page-layout";
import { ScheduledContext } from "./frame";
import { Hub } from "./hub";
import { LoadState } from "./load-state";

function SignInPrompt() {
  const { openPicker } = useWalletPicker();
  return (
    <EmptyState
      icon={<FlowArrowIcon />}
      title="Your workflows are private"
      description="Sign in to manage your private workflows, schedules and runs."
      action={
        <AomiButton variant="primary" onClick={() => openPicker()}>
          Sign in
        </AomiButton>
      }
    />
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
      <div className={pageLayout}>
        {viewer ? (
          <Hub key={viewer} owner={viewer} tab={tab ?? "saved"} id={id} />
        ) : (
          <>
            <h2 className="type-title-page">Workflows</h2>
            {restoring ? (
              <LoadState list what="your workflows" />
            ) : (
              <SignInPrompt />
            )}
          </>
        )}
      </div>
    </div>
  );
}
