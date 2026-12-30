import {
  useMessage,
  useThread,
  type TextMessagePartComponent,
} from "@assistant-ui/react";
import type { GuidedBlock } from "@/frame/guided-evidence";
import { fixedRequestLabel } from "@/frame/guided-next";
import { useOnboarding } from "@/frame/onboarding";
import { CapabilityMessageText } from "./capability-message-text";

type Content = readonly { type: string; text?: string }[] | string;
const textOf = (content: Content) =>
  typeof content === "string"
    ? content
    : content.map((part) => part.text ?? "").join("");

/** The button behind a message, when that message is one of the fixed requests
 * our own buttons send. A guest reads the button's words, not the request. The
 * message itself stays as it was sent. */
export function useRequestLabel() {
  const guest = useOnboarding() !== undefined;
  const id = useMessage((message) => message.id);
  const text = useMessage((message) => textOf(message.content as Content));
  return useThread(({ messages }) => {
    if (!guest) return undefined;
    // The answer that offered the button says what it was called.
    const at = messages.findIndex((message) => message.id === id);
    const answer = messages
      .slice(0, Math.max(0, at))
      .findLast((message) => message.role === "assistant");
    return fixedRequestLabel(
      text,
      answer?.metadata?.custom?.aomiOnboarding as GuidedBlock | undefined,
    );
  });
}

/** What the "Help me decide" button on an opening story adds to it. */
export const HELP_REQUEST =
  "Help me decide. Explain the case for and against with sources, then ask for my view.";

/** A question sent from a story carries that story and its figure in lines of
 * their own (see ideaMessage). They read as a small note under the question. */
export const GuidedQuestionText: TextMessagePartComponent = (props) => {
  const [question = "", ...rest] = props.text.split("\n\n");
  if (!/^(Story|Figure): /.test(rest[0] ?? ""))
    return <CapabilityMessageText {...props} />;
  return (
    <>
      <CapabilityMessageText {...props} text={question} />
      {rest.map((line, index) => {
        const [, label, url] =
          /^Story: (?:“(.*)”)? ?(https?:\/\/\S+)?$/.exec(line) ?? [];
        return (
          <p key={index} className="aui-question-note">
            {url ? (
              <a href={url} target="_blank" rel="noopener noreferrer nofollow">
                {label || url}
              </a>
            ) : line === HELP_REQUEST ? (
              "Help me decide"
            ) : (
              label || line.replace(/^Figure: /, "")
            )}
          </p>
        );
      })}
    </>
  );
};
