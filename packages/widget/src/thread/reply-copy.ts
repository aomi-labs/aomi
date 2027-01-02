import { plainReplyLabels } from "@aomi-labs/client/trace";

/** What a label reads as on screen, without the letters of its icon. */
function shownText(label: Element) {
  const copy = label.cloneNode(true) as Element;
  for (const mark of copy.querySelectorAll("[aria-hidden]")) mark.remove();
  return copy.textContent?.trim();
}

/** An answer's markdown as the person reads it in `root`: `{{wallet:w_1}}`
 * becomes the wallet's name, and the buttons under the answer stay out. */
export function readableReply(markdown: string, root: ParentNode | null) {
  const shown = new Map(
    [...(root?.querySelectorAll("[data-reply-label]") ?? [])].map((label) => [
      label.getAttribute("data-reply-label")!.toLowerCase(),
      shownText(label),
    ]),
  );
  const named = markdown.replace(
    /\{\{([^{}]+)\}\}/g,
    (tag, id: string) => shown.get(id.toLowerCase()) || tag,
  );
  return plainReplyLabels(named)
    .replace(/^[ \t]*\{\{(?:prompt|offer_sign_in)\b.*\}\}[ \t]*$/gm, "")
    .trim();
}
