"use client";

import { lazy, Suspense, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";

// Only a page that opens the guide loads it.
const AgentSetup = lazy(() => import("./agent-setup"));
const ignore = () => {};

/** “Use Aomi in your agent” without its button, for a host that opens it from
 * a link. Render it inside `AomiFrame.Root`. */
export function AgentGuide({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  // It stays mounted once opened, so it can slide away.
  const [used, setUsed] = useState(open);
  if (open && !used) setUsed(true);
  if (!used) return null;
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Suspense>
        <AgentSetup onEvent={ignore} />
      </Suspense>
    </Dialog.Root>
  );
}
