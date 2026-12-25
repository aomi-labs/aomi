// How many chats each person has with a bot (`threadMode`): a labelled Segmented
// switch plus the `?` that explains it. Used on each channel card. Lives here rather than in
// features/operate because channels-view already imports from
// features/integrations — the other direction would be a cycle.

import { Segmented, HelpHint } from "@aomi-labs/widget/controls";

const MODES = [
  { value: "single", label: "One" },
  { value: "multi", label: "Several" },
] as const;

/** The 2-option switch: the selected mode is the segment chip. */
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
      label="Chats per person"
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
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-aomi-muted type-meta mr-auto">
        Chats per person
      </span>
      <ThreadModeToggle value={value} onChange={onChange} disabled={disabled} />
      <HelpHint
        label="chats per person"
        text={
          tooltip ??
          "One keeps each person in a single chat with the bot. Several lets them have separate chats. Either way, /new starts a fresh one."
        }
      />
    </div>
  );
}
