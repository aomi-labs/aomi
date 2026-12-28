"use client";

import { useContext } from "react";
import type { WorkflowsTab } from "@/frame/navigation";
import { FlowArrowIcon } from "@/icons/ui-icons";
import { PageTitle, pageLayout } from "@/ui/aomi/page-layout";
import { SignInPrompt } from "@/wallet/picker/sign-in-prompt";
import { ScheduledContext } from "./frame";
import { Hub } from "./hub";
import { LoadState } from "./load-state";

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
        ) : restoring ? (
          <>
            <PageTitle title="Workflows" />
            <LoadState list what="your workflows" />
          </>
        ) : (
          <>
            <PageTitle title="Workflows" />
            <SignInPrompt
              icon={<FlowArrowIcon />}
              title="Your workflows are private"
            />
          </>
        )}
      </div>
    </div>
  );
}
