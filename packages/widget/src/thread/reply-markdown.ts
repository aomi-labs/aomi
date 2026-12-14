import { parseAomiReference } from "@aomi-labs/client";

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
const literal = (value: string): Node => ({ type: "text", value });

/** Parse only text leaves and completed, bounded fences. No raw HTML pass,
 * no SVG from the model, no rewriting inside URLs or code samples. */
export function remarkReply() {
  return (tree: Node, file: { value: unknown }) => {
    const source = String(file.value);
    let remaining = 64;
    let blocks = 4;
    function visit(node: Node): Node[] {
      if (skip.has(node.type)) return [node];
      if (node.type === "code") {
        const body = node.value ?? "";
        if (
          blocks <= 0 ||
          body.length > 4096 ||
          !node.position ||
          (node.lang !== "chart" && node.lang !== "mermaid")
        )
          return [node];
        const raw = source.slice(
          node.position.start.offset,
          node.position.end.offset,
        );
        const start = /^([~`]{3,})/.exec(raw)?.[1];
        const end = /\n\s*([~`]{3,})\s*$/.exec(raw)?.[1];
        if (!start || !end || !end.startsWith(start)) return [node];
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
      if (node.type !== "text" || !node.value || !remaining) {
        if (node.children) node.children = node.children.flatMap(visit);
        return [node];
      }
      const parts: Node[] = [];
      let i = 0;
      for (const match of node.value.matchAll(/\{\{([^{}\s]{1,240})\}\}/g)) {
        const id = match[1]!;
        if (!parseAomiReference(id)) continue;
        if (match.index! > i)
          parts.push(literal(node.value.slice(i, match.index)));
        parts.push({
          type: "replyLabel",
          data: { hName: "span", hProperties: { "data-reply-id": id } },
        });
        i = match.index! + match[0].length;
        if (--remaining === 0) break;
      }
      if (!i) return [node];
      if (i < node.value.length) parts.push(literal(node.value.slice(i)));
      return parts;
    }
    visit(tree);
  };
}
