import { fixedRequestLabel } from "@/frame/guided-next";
import { HELP_REQUEST } from "./guided-question";

type Message = {
  role: string;
  content: readonly { type: string; text?: string }[];
};

/**
 * The last question a guest asked in their own words, on one line so that
 * pasting it never sends half of it. Requests our buttons send and the story
 * or figure a card adds are not part of it.
 */
export function guestQuestion(messages: readonly Message[]) {
  for (let at = messages.length - 1; at >= 0; at -= 1) {
    const { role, content } = messages[at]!;
    if (role !== "user") continue;
    const text = content.map((part) => part.text ?? "").join("");
    // "Continue" resumes a paused turn (ContinueAfterPause in thread.tsx).
    if (text === "Continue" || fixedRequestLabel(text)) continue;
    const question = text
      .split("\n\n")
      .filter(
        (part, i) =>
          !i || (part !== HELP_REQUEST && !/^(Story|Figure): /.test(part)),
      )
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (question) return question;
  }
}
