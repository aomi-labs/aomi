import { forwardRef } from "react";
import type { IconProps } from "@phosphor-icons/react";

/** Workflow steps, on the same 256-unit grid as Phosphor Regular. */
export const WorkflowsIcon = forwardRef<SVGSVGElement, IconProps>(
  function WorkflowsIcon(
    {
      size = "1em",
      color = "currentColor",
      weight: _weight,
      mirrored,
      ...props
    },
    ref,
  ) {
    return (
      <svg
        ref={ref}
        viewBox="0 0 256 256"
        width={size}
        height={size}
        fill="none"
        stroke={color}
        strokeWidth="16"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform={mirrored ? "scale(-1 1)" : undefined}
        {...props}
      >
        <rect x="32" y="32" width="72" height="72" rx="16" />
        <path d="M68 104v68a16 16 0 0 0 16 16h68" />
        <rect x="152" y="152" width="72" height="72" rx="16" />
      </svg>
    );
  },
);
