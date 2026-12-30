import type { ComponentProps } from "react";
import { Notice } from "@aomi-labs/widget/host-composition";

/** A notice over the top of the page, whatever page is open. */
export function TopNotice(props: ComponentProps<typeof Notice>) {
  return (
    <div className="bg-aomi-raised z-toast rounded-control shadow-popover absolute inset-x-4 top-4">
      <Notice {...props} />
    </div>
  );
}
