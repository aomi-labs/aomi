import type { Event, UserInputAction } from "@aomi-labs/client";
import { questionReceipt } from "@aomi-labs/client/viem";

export const HELP = "Help me decide";

/**
 * The message that asks for a fresh quote after sign-in. It repeats only what
 * the visitor answered in this turn, never the reply's own words. Without an
 * answer there is no confirmed plan to ask about.
 */
export function reviewRequest(
  events: readonly Event[],
  turnId: string | undefined,
): string | null {
  const answered = new Map<string, UserInputAction>();
  for (const event of events)
    if (
      turnId &&
      event.type === "action" &&
      event.turn_id === turnId &&
      event.request.type === "user_input" &&
      event.result?.status === "user_input"
    )
      answered.set(event.id, event as UserInputAction);
  const answers = [...answered.values()].flatMap((action) =>
    (questionReceipt(action).details ?? [])
      .filter(({ value }) => value !== HELP)
      .map(({ label, value }) => `- ${label} ${value}`),
  );
  return answers.length
    ? [
        "Get a fresh quote for the plan above so I can review it. Don’t prepare, sign or submit anything.",
        "",
        "My answers:",
        ...answers,
      ].join("\n")
    : null;
}
