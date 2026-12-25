"use client";

import { useState } from "react";

import { cn } from "@/lib/cn";
import type { ReactElement, ReactNode } from "react";
import { QuestionIcon } from "@/icons/ui-icons";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { RollingNumber } from "./rolling-number";

/**
 * The heading above a `ListGroup` or card: the title, then an optional
 * count, a short muted detail and a help tooltip for anything longer;
 * `action` sits at the far end.
 *
 * `size` follows the type rule in themes/default.css: `panel` (the default,
 * `type-section` 15) inside Chat panels, modals, sheets and the activity
 * panel; `page` (`type-section-page` 18) over a section of a full page
 * or of Settings.
 */
export function SectionHeader({
  title,
  size = "panel",
  as: Heading = "h3",
  id,
  count,
  help,
  detail,
  action,
  className,
}: {
  title: string;
  size?: "panel" | "page";
  as?: "h2" | "h3";
  id?: string;
  /** Tabular tally shown after the title, e.g. the number of rows. */
  count?: ReactNode;
  /** Tooltip text behind a (?) button, labelled "About {title}". */
  help?: string;
  /** Short static context inline after the title (a few words or a count). */
  detail?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-7 items-center justify-between gap-3",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Heading
          id={id}
          className={cn(
            size === "page" ? "type-section-page" : "type-section",
            "max-w-full shrink-0 truncate",
          )}
        >
          {title}
        </Heading>
        {count !== undefined && count !== null ? (
          <span className="type-meta text-aomi-muted tabular-nums">
            {typeof count === "number" ? (
              <RollingNumber value={count} />
            ) : (
              count
            )}
          </span>
        ) : null}
        {detail ? (
          <span className="type-meta text-aomi-muted truncate">{detail}</span>
        ) : null}
        {help ? <HelpHint label={title} text={help} /> : null}
      </div>
      {action ? (
        <div className="flex shrink-0 items-center gap-1.5">{action}</div>
      ) : null}
    </div>
  );
}

/** A small (?) button that explains `label` in a tooltip. */
export function HelpHint({ label, text }: { label: string; text: string }) {
  return (
    <TapTooltip text={text}>
      <button
        type="button"
        aria-label={`About ${label}`}
        className="text-aomi-muted hover:text-aomi-fg flex size-5 shrink-0 items-center justify-center rounded-full transition-colors"
      >
        <QuestionIcon size={16} />
      </button>
    </TapTooltip>
  );
}

/** `text` over a button, on hover, focus and tap. */
export function TapTooltip({
  text,
  children,
}: {
  text: string;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger
        asChild
        onClick={(event) => {
          // Radix normally closes tooltips on activation.
          event.preventDefault();
          setOpen(true);
        }}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent
        side="top"
        sideOffset={6}
        className="z-popover max-w-64 text-pretty"
      >
        {text}
      </TooltipContent>
    </Tooltip>
  );
}
