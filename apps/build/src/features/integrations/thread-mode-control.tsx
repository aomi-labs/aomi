// Shared thread-mode control: the shared Segmented switch plus the `?` whose
// tooltip carries the explanation. Used on each channel card (channels-view) and in
// the "How Telegram bots work" explainer. Lives here rather than in
// features/operate because channels-view already imports from
// features/integrations — the other direction would be a cycle.

import { Segmented } from "@aomi-labs/widget/controls";
import { HelpBadge } from "@/components/help-badge";

const MODES = [
  { value: "single", label: "Single thread" },
  { value: "multi", label: "Multiple threads" },
] as const;

/** The shared 2-option switch: the selected mode is the segment chip. */
export function ThreadModeToggle({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  return (
    <Segmented
      label="Thread mode"
      value={value === "multi" ? "multi" : "single"}
      onChange={onChange}
      disabled={disabled}
      options={MODES}
    />
  );
}

/** The toggle with the `?` on its right: the explanation lives in the
 *  tooltip. */
export function ThreadModeControl({
  value,
  onChange,
  disabled,
  tooltip,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  tooltip?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <ThreadModeToggle value={value} onChange={onChange} disabled={disabled} />
      <HelpBadge label="About thread mode">
        {tooltip ??
          "Single thread gives each person one default conversation. Choose Multiple threads for separate conversations. In either mode, /new starts a fresh conversation."}
      </HelpBadge>
    </div>
  );
}
