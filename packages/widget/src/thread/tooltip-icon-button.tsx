"use client";

import { cn } from "@/lib/cn";
import { forwardRef } from "react";
import { Slottable } from "@radix-ui/react-slot";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { AomiButton, type AomiButtonProps } from "@/ui/aomi/button";

export type TooltipIconButtonProps = AomiButtonProps & {
  tooltip: string;
  side?: "top" | "bottom" | "left" | "right";
};

export const TooltipIconButton = forwardRef<
  HTMLButtonElement,
  TooltipIconButtonProps
>(({ children, tooltip, side = "bottom", className, ...rest }, ref) => {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <AomiButton
          variant="ghost"
          size="icon"
          {...rest}
          className={cn(
            "aui-button-icon rounded-control size-6 p-1",
            className,
          )}
          ref={ref}
        >
          <Slottable>{children}</Slottable>
          <span className="aui-sr-only sr-only">{tooltip}</span>
        </AomiButton>
      </TooltipTrigger>
      <TooltipContent side={side}>{tooltip}</TooltipContent>
    </Tooltip>
  );
});

TooltipIconButton.displayName = "TooltipIconButton";
