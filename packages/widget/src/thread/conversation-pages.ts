import type { Event, UserInputAction } from "@aomi-labs/client";

type Message = {
  id: string;
  role: string;
  metadata?: { custom?: unknown };
};

export type ConversationPage = {
  messages: number[];
  question?: UserInputAction;
  answer?: UserInputAction;
};

/** The projected transcript remains the only source of messages. A submitted
 * question resumes an assistant message in place, so give the settled prompt
 * its own place in history and keep the live assistant on the answer page. */
export function conversationPages(
  messages: readonly Message[],
  events: readonly Event[],
): ConversationPage[] {
  const decisions = new Map<string, UserInputAction>();
  for (const event of events) {
    if (
      event.type !== "action" ||
      event.request.type !== "user_input" ||
      event.state === "pending" ||
      !(
        event.result?.status === "user_input" ||
        (event.result?.status === "rejected" &&
          event.result.reason === "Skipped by user")
      )
    )
      continue;
    decisions.set(event.id, event as UserInputAction);
  }

  const byTurn = new Map<string, UserInputAction[]>();
  for (const answer of decisions.values()) {
    if (!answer.turn_id) continue;
    const turn = byTurn.get(answer.turn_id) ?? [];
    turn.push(answer);
    byTurn.set(answer.turn_id, turn);
  }

  // Page zero is the opening. System notices and streamed revisions never
  // advance the reader. A follow-up can split one turn into several rows.
  let page: ConversationPage = { messages: [] };
  const pages = [page];
  for (const [index, message] of messages.entries()) {
    if (message.role === "user" || pages.length === 1) {
      page = { messages: [] };
      pages.push(page);
    }
    if (message.role === "assistant" && byTurn.size) {
      const metadata = message.metadata?.custom as
        | { aomiTurnId?: string; aomiTraceClosedAt?: number }
        | undefined;
      const turnId =
        metadata?.aomiTurnId ??
        (message.id.startsWith("turn:") ? message.id.slice(5) : undefined);
      if (turnId) {
        const remaining = byTurn.get(turnId) ?? [];
        while (remaining.length) {
          const answer = remaining[0]!;
          const at =
            answer.occurred_at < 1e12
              ? answer.occurred_at * 1000
              : answer.occurred_at;
          if (
            metadata?.aomiTraceClosedAt !== undefined &&
            at > metadata.aomiTraceClosedAt
          )
            break;
          remaining.shift();
          page.question = answer;
          page = { messages: [], answer };
          pages.push(page);
        }
      }
    }
    page.messages.push(index);
  }
  return pages;
}
