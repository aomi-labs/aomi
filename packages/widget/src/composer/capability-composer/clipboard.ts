import type { ClipboardEvent } from "react";
import type { PickerItem } from "./model";

type Tag = Pick<PickerItem, "kind" | "id" | "label"> & { asset?: PickerItem };
type Part = string | Tag;

// The system clipboard receives only the visible text and an opaque marker.
// Wallet ids, holdings and package hints stay inside the originating frame.
const tags = new WeakMap<Element, Tag>();
const copies = new WeakMap<
  object,
  { marker: string; text: string; parts: Part[] }
>();

export function registerMessageTag(node: Element | null, tag: Tag) {
  if (node) tags.set(node, tag);
}

function messageCopy(root: HTMLElement, scope?: object, selection?: Range) {
  const range = document.createRange();
  range.selectNodeContents(root);
  const text = (selection ?? range).toString();
  if (!scope || !crypto.randomUUID) return { text };
  if (selection) range.setEnd(selection.startContainer, selection.startOffset);
  const start = selection ? range.toString().length : 0;
  let offset = 0;
  const parts: Part[] = [];
  for (const node of root.querySelectorAll("[data-message-tag]")) {
    const tag = tags.get(node);
    if (!tag) continue;
    range.setEndBefore(node);
    const index = range.toString().length - start;
    // A selection ending inside a chip copies only the selected characters.
    if (index < 0 || !text.startsWith(tag.label, index)) continue;
    parts.push(text.slice(offset, index), tag);
    offset = index + tag.label.length;
  }
  if (!parts.length) return { text };
  parts.push(text.slice(offset));
  const marker = crypto.randomUUID();
  copies.set(scope, { marker, text, parts });
  const span = document.createElement("span");
  span.dataset.aomiCopy = marker;
  span.textContent = text;
  return { text, html: span.outerHTML };
}

export function copySelection(
  event: ClipboardEvent<HTMLElement>,
  scope?: object,
) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  if (!event.currentTarget.contains(range.commonAncestorContainer)) return;
  const { text, html } = messageCopy(event.currentTarget, scope, range);
  event.preventDefault();
  event.clipboardData.setData("text/plain", text);
  if (html) event.clipboardData.setData("text/html", html);
}

export async function copyMessage(root: HTMLElement, scope?: object) {
  const { text, html } = messageCopy(root, scope);
  if (
    html &&
    typeof ClipboardItem !== "undefined" &&
    navigator.clipboard.write
  ) {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": new Blob([text], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      }),
    ]);
  } else {
    await navigator.clipboard.writeText(text);
  }
}

export function pastedParts(
  data: DataTransfer,
  items: readonly PickerItem[],
  scope?: object,
) {
  const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
  const clip = scope && copies.get(scope);
  if (
    !clip ||
    clip.text !== text ||
    !data.getData("text/html").includes(clip.marker)
  )
    return [text];
  return clip.parts.map((part) => {
    if (typeof part === "string") return part;
    // Resolve against today's catalog. An unlinked wallet or disabled agent
    // remains ordinary text, even when its old label still matches.
    return (
      part.asset ??
      items.find(
        (item) =>
          !item.disabled &&
          item.kind === part.kind &&
          (item.id === part.id || item.walletIds?.includes(part.id)),
      ) ??
      part.label
    );
  });
}
