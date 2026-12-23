import { useEffect, useRef } from "react";
import { useAomiRuntime } from "@aomi-labs/react";

/** The first send materializes the initial UUID without changing its selection. */
export function CreateThreadObserver({
  onMaterialized,
}: {
  onMaterialized: (id: string, title?: string) => void;
}) {
  const runtime = useAomiRuntime();
  const id = runtime.currentThreadId;
  const metadata = runtime.getThreadMetadata(id);
  const title = metadata?.title;
  const materialized = Boolean(title) && metadata?.pending === false;
  const hasMessages = runtime.getMessages(id).length > 0;
  const callback = useRef(onMaterialized);
  useEffect(() => {
    callback.current = onMaterialized;
  }, [onMaterialized]);
  useEffect(() => {
    if (hasMessages || materialized) callback.current(id, title || undefined);
  }, [id, title, hasMessages, materialized]);
  return null;
}
