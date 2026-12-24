import { useEffect, useRef } from "react";
import { useAomiRuntime } from "@aomi-labs/react";

export const builder = { agent: "aomi/builder" } as const;

// The first send can materialize the initial UUID without changing selection.
// Refresh after server acknowledgement and on completion, never from an optimistic message.
export function CreateThreadObserver({
  onMaterialized,
}: {
  onMaterialized: (id: string, title?: string) => void;
}) {
  const runtime = useAomiRuntime();
  const id = runtime.currentThreadId;
  const title = runtime.getThreadMetadata(id)?.title;
  const ready = runtime.isRemoteThread?.(id) && !runtime.isSubmitting;
  const callback = useRef(onMaterialized);
  useEffect(() => {
    callback.current = onMaterialized;
  }, [onMaterialized]);
  useEffect(() => {
    if (ready) callback.current(id, title || undefined);
  }, [id, title, ready, runtime.isRunning]);
  return null;
}
