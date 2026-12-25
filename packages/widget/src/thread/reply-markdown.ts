import { replyPrompts } from "@aomi-labs/client/trace";
import { parseAomiReference, tokenChainLabel } from "@aomi-labs/client";

type Node = {
  type: string;
  children?: Node[];
  lang?: string | null;
  meta?: string | null;
  value?: string;
  data?: { hName: string; hProperties: Record<string, string> };
  position?: { start: { offset?: number }; end: { offset?: number } };
};

const skip = new Set(["html", "image", "imageReference", "definition"]);
const visuals = ["chart", "mermaid", "plan"];
const literal = (value: string): Node => ({ type: "text", value });

// A link caption cannot contain a second interactive control. The same
// plain labels keep failed visuals and over-budget replies readable.
const displayReference =
  /\{\{\s*(asset|chain)\s*:\s*([^{}\n]{1,240}?)\s*\}\}/gi;

export function plainReplyLabels(text: string) {
  return text.replace(displayReference, (_, kind: string, value: string) => {
    if (kind.toLowerCase() === "asset") return value.toUpperCase();
    const ref = parseAomiReference("chain:" + value.toLowerCase());
    return ref?.kind === "chain" ? tokenChainLabel(ref.value) : value;
  });
}

// Delegated notes and sidebar summaries have no reply scope. Resolve display
// labels there without activating prompts or looking up the parent’s facts.
export function remarkNoteLabels() {
  function visit(node: Node) {
    if (node.type === "text" || node.type === "inlineCode") {
      if (node.value) node.value = plainReplyLabels(node.value);
    } else {
      node.children?.forEach(visit);
    }
  }
  return visit;
}

/** Parse only text leaves and completed, bounded fences. No raw HTML pass,
 * no SVG from the model, no rewriting inside URLs or code samples. */
export function remarkReply({ running = false } = {}) {
  return (tree: Node, file: { value: unknown }) => {
    const source = String(file.value);
    let remaining = 64;
    let blocks = 4;
    function visit(node: Node, inLink = false): Node[] {
      if (node.type === "link" || node.type === "linkReference") inLink = true;
      if (
        node.type === "inlineCode" &&
        /^\{\{\s*(?:asset|chain)\s*:[^{}]+\}\}$/i.test(node.value ?? "")
      )
        return visit(literal(node.value!), inLink);

      if (skip.has(node.type)) return [node];
      if (node.type === "code") {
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
        if (!closed || blocks <= 0 || body.length > 4096) {
          node.value = plainReplyLabels(body);
          return [node];
        }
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
        if (node.children)
          node.children = node.children.flatMap((child) =>
            visit(child, inLink),
          );
        return [node];
      }
      if (inLink || !remaining) return [literal(plainReplyLabels(node.value))];
      const parts: Node[] = [];
      let i = 0;
      for (const match of node.value.matchAll(/\{\{([^{}\n]{1,240})\}\}/g)) {
        const id = match[1]!
          .trim()
          .replace(
            /^(asset|chain)\s*:\s*(.+)$/i,
            (_, kind: string, value: string) =>
              kind.toLowerCase() === "asset"
                ? "asset:" + value.toUpperCase()
                : "chain:" + value.toLowerCase(),
          );
        if (!parseAomiReference(id)) continue;
        if (match.index! > i)
          parts.push(
            literal(plainReplyLabels(node.value.slice(i, match.index))),
          );
        parts.push({
          type: "replyLabel",
          data: { hName: "span", hProperties: { "data-reply-id": id } },
        });
        i = match.index! + match[0].length;
        if (--remaining === 0) break;
      }
      if (!i) return [literal(plainReplyLabels(node.value))];
      if (i < node.value.length)
        parts.push(literal(plainReplyLabels(node.value.slice(i))));
      return parts;
    }
    const last = tree.children?.at(-1);
    // The offer may name the action, {{offer_sign_in:Lend my $372}}, and share
    // its paragraph with the prompt lines above it.
    const closing =
      last?.type === "paragraph" && last.position
        ? source.slice(last.position.start.offset, last.position.end.offset)
        : "";
    const offer =
      /^(?:\{\{prompt:[^{}]*\}\}\s*\n\s*)*\{\{offer_sign_in(?::([^{}|<>\n]{1,40}))?\}\}$/.exec(
        closing.trim(),
      );
    if (offer) {
      const end = last!.position!.start.offset! + closing.lastIndexOf("{{");
      if (closing.trim().startsWith("{{offer_sign_in")) tree.children!.pop();
      else last!.position!.end.offset = end;
    }
    const prompts = takeReplyPrompts(tree, source);
    visit(tree);
    // Attach only a plan that passed the same fence and size checks as the cards.
    const plan = tree.children?.findLast(
      (node) => node.data?.hProperties["data-reply-block"] === "plan",
    )?.data?.hProperties["data-reply-body"];
    if (offer && !running)
      tree.children!.push({
        type: "offerSignIn",
        data: {
          hName: "div",
          hProperties: {
            "data-offer-sign-in": offer[1]
              ? (replyPrompts(["{{prompt:" + offer[1] + "}}"])[0] ?? "")
              : "",
            "data-offer-others": prompts.slice(0, 2).join("\n"),
            "data-offer-plan": plan ?? "",
          },
        },
      });
    else if (prompts.length && !running)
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
