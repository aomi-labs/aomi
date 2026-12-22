"use client";

import { useState } from "react";
import { AomiApiError } from "@aomi-labs/client";
import { useAomiDisplayCache, useAomiRuntime } from "@aomi-labs/react";
import { useFrameNavigation } from "@/frame/navigation";
import { requestCapabilityMention } from "@/composer/capability-composer/model";
import { FlowArrowIcon } from "@/icons/ui-icons";

export type Ask = (text?: string) => void;

export function useAskWorkflow() {
  const runtime = useAomiRuntime();
  const cache = useAomiDisplayCache();
  const { navigate } = useFrameNavigation();
  const [failure, setFailure] = useState(false);
  const [busy, setBusy] = useState(false);
  const ask = async (text?: string) => {
    if (busy) return;
    setBusy(true);
    setFailure(false);
    try {
      if (!cache?.client) throw new Error("Chat unavailable");
      const thread = await runtime.createThread();
      const id = "aomi/workflows";
      requestCapabilityMention(
        {
          kind: "package",
          id,
          thread,
          text,
          // The runtime reuses an unsent local chat. Keep its draft intact.
          replace: thread !== runtime.currentThreadId,
          tags: [
            {
              kind: "package",
              id,
              key: "package:" + id,
              label: "Workflows",
              searchText: id,
              Icon: FlowArrowIcon,
            },
          ],
        },
        cache.client,
      );
      // Leave only once the chat has the request, so a failure stays visible.
      navigate({ name: "chat" });
    } catch {
      setFailure(true);
    } finally {
      setBusy(false);
    }
  };
  return { ask, busy, failure };
}

export function workflowError(e: unknown) {
  if (e instanceof AomiApiError) {
    if (e.code === "schedule_time_passed")
      return "The scheduled time has passed. Choose a new time.";
    if (e.status === 409)
      return "This version has changed. Reopen the workflow to review it.";
    if (e.status === 403) return "You don’t have permission for this action.";
    if (e.status === 400 || e.status === 422)
      return "Check your inputs and wallet access. Reopen the workflow if its version has changed.";
  }
  return "Couldn’t complete the request. Try again.";
}
