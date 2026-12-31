import { plainReplyLabels, replyPrompts } from "@aomi-labs/client/trace";
import {
  parseAomiReference,
  shortAddress,
  tokenChainLabel,
} from "@aomi-labs/client";

type Node = {
  type: string;
  children?: Node[];
  lang?: string | null;
  meta?: string | null;
  value?: string;
  data?: { hName: string; hProperties: Record<string, string> };
  position?: { start: { offset?: number }; end: { offset?: number } };
};

const skip = new Set([
  "link",
  "linkReference",
  "inlineCode",
  "html",
  "image",
  "imageReference",
  "definition",
]);
const visuals = ["chart", "mermaid"];
/** Guest answers saved in December 2026 can hold a ~~~plan block of up to three
 * "label | value | note" lines. It has no picture any more, so it reads as a
 * list. Anything else in such a block stays code. */
function planList({ lang, value = "" }: Node): Node | undefined {
  if (lang !== "plan") return;
  const rows = value
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => line.split("|").map((part) => part.trim()));
  if (
    !rows.length ||
    rows.length > 3 ||
    !rows.every(([label, amount, , ...rest]) => label && amount && !rest.length)
  )
    return;
  return {
    type: "list",
    children: rows.map(([label, amount, note]) => ({
      type: "listItem",
      children: [
        {
          type: "paragraph",
          children: [literal(`${label}: ${amount}${note ? ` (${note})` : ""}`)],
        },
      ],
    })),
  };
}
const literal = (value: string): Node => ({ type: "text", value });

// Notes, link captions and overflow text cannot host interactive reply labels.
function resolvePlainLabels(node: Node) {
  if (
    node.value &&
    (node.type === "text" ||
      (node.type === "code" && visuals.includes(node.lang ?? "")) ||
      (node.type === "inlineCode" && /^\{\{[^{}]+\}\}$/.test(node.value)))
  )
    node.value = plainReplyLabels(node.value);
  node.children?.forEach(resolvePlainLabels);
}

/** The closing paragraph that invites a sign-in. */
export const OFFER_SIGN_IN =
  /^(?:\{\{prompt:[^{}]*\}\}\s*\n\s*)*\{\{offer_sign_in(?::[^{}|<>\n]{1,40})?\}\}$/;

/** Parse only text leaves and completed, bounded fences. No raw HTML pass,
 * no SVG from the model, no rewriting inside URLs or code samples. */
export function remarkReply({
  running = false,
  labelsOnly = false,
  notes = false,
  foldDetails = false,
  structured = false,
  guided = false,
} = {}) {
  return (tree: Node, file: { value: unknown }) => {
    if (notes) return resolvePlainLabels(tree);
    const source = String(file.value);
    let remaining = 64;
    let blocks = 4;
    function visit(node: Node): Node[] {
      if (skip.has(node.type)) return [node];
      if (node.type === "code") {
        if (labelsOnly) return [node];
        const body = node.value ?? "";
        if (!node.position) return [node];
        const raw = source.slice(
          node.position.start.offset,
          node.position.end.offset,
        );
        const start = /^([~`]{3,})/.exec(raw)?.[1];
        const end = /\n\s*([~`]{3,})\s*$/.exec(raw)?.[1];
        if (!start) return [node];
        const closed = end?.startsWith(start);
        const lang = node.lang ?? "";
        const plan = closed && planList(node);
        if (plan) return visit(plan);
        if (!visuals.includes(lang)) {
          // A stream can split the language name itself.
          if (
            running &&
            !closed &&
            !body &&
            !node.meta &&
            visuals.some((name) => name.startsWith(lang))
          )
            return [];
          return [node];
        }
        if (!closed && running) {
          return [
            {
              type: "pendingVisual",
              data: {
                hName: "div",
                hProperties: { "data-reply-pending": lang },
              },
            },
          ];
        }
        if (!closed || blocks <= 0 || body.length > 4096) return [node];
        blocks--;
        const language = [node.lang, node.meta].filter(Boolean).join(" ");
        return [
          {
            type: "replyBlock",
            data: {
              hName: "div",
              hProperties: {
                "data-reply-block": language,
                "data-reply-body": body,
              },
            },
          },
        ];
      }
      if (node.type !== "text" || !node.value) {
        if (node.children) node.children = node.children.flatMap(visit);
        if (guided && node.type === "paragraph" && !node.children?.length)
          return [];
        return [node];
      }
      // A guided reply can echo a host read ID outside the private block.
      // Only the host can resolve it. Leave Markdown links and examples alone.
      if (guided && !labelsOnly) {
        node.value = node.value
          .replace(/\[visual t_[a-f0-9]{10}\]/g, "")
          .replace(
            /(?:\{\{t_(?:[a-f0-9]{10}|id)#\/[^{}\s]+\}\}%?[ \t]*)+/g,
            (refs) =>
              /[ \t]$/.test(refs)
                ? "(reading unavailable) "
                : "(reading unavailable)",
          );
        if (!node.value) return [];
      }
      if (!remaining) return [node];
      const parts: Node[] = [];
      let i = 0;
      for (const match of node.value.matchAll(/\{\{([^{}\s]{1,240})\}\}/g)) {
        const id = match[1]!;
        const ref = parseAomiReference(id);
        if (!ref) continue;
        if (match.index! > i)
          parts.push(literal(node.value.slice(i, match.index)));
        // A delegated note may quote a ticker or an address. Only a scoped
        // host result may supply the identity behind a rich label.
        if (labelsOnly && ref.kind !== "out") {
          const label =
            "address" in ref
              ? tokenChainLabel(ref.chain) + " " + shortAddress(ref.address)
              : ref.kind === "chain"
                ? tokenChainLabel(ref.value)
                : ref.kind === "asset"
                  ? ref.value.toUpperCase()
                  : ref.value;
          parts.push(literal(label));
        } else {
          parts.push({
            type: "replyLabel",
            data: { hName: "span", hProperties: { "data-reply-id": id } },
          });
        }
        i = match.index! + match[0].length;
        if (--remaining === 0) break;
      }
      if (!i) return [node];
      if (i < node.value.length) parts.push(literal(node.value.slice(i)));
      return parts;
    }
    const last = tree.children?.at(-1);
    // The offer may share its paragraph with the prompt lines above it. A name
    // in it, {{offer_sign_in:Lend my $372}}, is read and never shown or sent.
    const closing =
      last?.type === "paragraph" && last.position
        ? source.slice(last.position.start.offset, last.position.end.offset)
        : "";
    const offer = OFFER_SIGN_IN.test(closing.trim());
    if (offer) {
      const end = last!.position!.start.offset! + closing.lastIndexOf("{{");
      if (closing.trim().startsWith("{{offer_sign_in")) tree.children!.pop();
      else last!.position!.end.offset = end;
    }
    const prompts = takeReplyPrompts(tree, source);
    visit(tree);
    resolvePlainLabels(tree);
    // Fold only the explanation. Verified top-level actions stay visible
    // outside the disclosure.
    if (foldDetails && tree.children?.length)
      tree.children = [
        {
          type: "guidedDetails",
          data: { hName: "div", hProperties: { "data-guided-details": "" } },
          children: tree.children,
        },
      ];
    if (offer && !running && !structured && !labelsOnly)
      tree.children!.push({
        type: "offerSignIn",
        data: {
          hName: "div",
          hProperties: {
            "data-offer-sign-in": "",
            "data-offer-others": prompts.slice(0, 2).join("\n"),
          },
        },
      });
    else if (prompts.length && !running && !labelsOnly)
      tree.children?.push({
        type: "replyPrompts",
        data: {
          hName: "div",
          hProperties: {
            "data-reply-prompts": prompts.join("\n"),
          },
        },
      });
  };
}

// Only trailing plain-text lines in top-level paragraphs are suggestions.
// Never interpret examples inside links, code, tables, lists or quotations.
function takeReplyPrompts(tree: Node, source: string) {
  const lines: string[] = [];
  while (tree.children?.length) {
    const last = tree.children.at(-1)!;
    if (
      last.type !== "paragraph" ||
      !last.position ||
      !last.children?.every((c) => c.type === "text" || c.type === "break")
    )
      break;
    const raw = source.slice(
      last.position.start.offset,
      last.position.end.offset,
    );
    const group = raw.trim().split(/\r?\n/);
    if (!group.every((line) => /^\{\{prompt:[^{}]*\}\}$/.test(line.trim())))
      break;
    tree.children.pop();
    for (const line of group.reverse()) lines.push(line.trim());
  }
  return replyPrompts(lines.reverse());
}
