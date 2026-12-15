import { Lexer, type Token, type Tokens } from "marked";
import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { replyPrompts } from "@aomi-labs/client/trace";
import { paint, plain, plainText } from "../trace";
import type { References } from "./references";
import { visual } from "./visuals";

function inline(tokens: Token[], refs: References): string {
  return tokens
    .map((t) => {
      const content = () =>
        "tokens" in t && t.tokens
          ? inline(t.tokens ?? [], refs)
          : refs.text(plainText("text" in t ? t.text : t.raw));
      switch (t.type) {
        case "strong":
          return paint.bold(content());
        case "em":
          return paint.italic(content());
        case "del":
          return paint.strike(content());
        case "codespan":
          return paint.yellow(plain(t.text));
        case "br":
          return "\n";
        case "link": {
          const label = content(),
            url = plain(t.href);
          return (
            paint.underline(label) +
            (label === url || !/^https?:\/\//i.test(url)
              ? ""
              : paint.dim(" (" + url + ")"))
          );
        }
        default:
          return content();
      }
    })
    .join("");
}

/** Measure rendered cells, not the Markdown or ANSI bytes. Preserve long values
 * on narrow terminals by switching to one field per line. */
function table(t: Tokens.Table, refs: References, width: number) {
  const cells = (row: Tokens.TableCell[]) =>
    row.map((cell) => inline(cell.tokens, refs).replace(/\n/g, " "));
  const head = cells(t.header),
    rows = t.rows.map(cells);
  const sizes = head.map((name, i) =>
    Math.max(visibleWidth(name), ...rows.map((r) => visibleWidth(r[i] ?? ""))),
  );
  if (sizes.reduce((a, b) => a + b + 2, -2) > width)
    return rows.flatMap((row, i) => [
      ...(i ? [""] : []),
      ...row.map((cell, j) => paint.dim(head[j] + "  ") + cell),
    ]);
  const line = (row: string[]) =>
    row
      .map((cell, i) => {
        const pad = " ".repeat(sizes[i]! - visibleWidth(cell));
        return t.align[i] === "right" ? pad + cell : cell + pad;
      })
      .join("  ")
      .trimEnd();
  return [
    paint.bold(line(head)),
    paint.dim(sizes.map((s) => "─".repeat(s)).join("  ")),
    ...rows.map(line),
  ];
}

function blocks(tokens: Token[], refs: References, width: number): string[] {
  const lines: string[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case "space":
        if (lines.length && lines.at(-1)) lines.push("");
        break;
      case "heading":
        lines.push(paint.bold(inline(t.tokens ?? [], refs)));
        break;
      case "blockquote":
        lines.push(
          ...blocks(t.tokens ?? [], refs, width - 2).map(
            (l) => paint.dim("│ ") + l,
          ),
        );
        break;
      case "table":
        lines.push(...table(t as Tokens.Table, refs, width));
        break;
      case "list": {
        for (const [i, item] of t.items.entries()) {
          const bullet = t.ordered ? String(Number(t.start) + i) + ". " : "• ";
          const rows = blocks(item.tokens, refs, width - bullet.length).flatMap(
            (l) => wrapTextWithAnsi(l, Math.max(1, width - bullet.length)),
          );
          lines.push(
            ...rows.map(
              (row, j) =>
                (j ? " ".repeat(bullet.length) : paint.dim(bullet)) + row,
            ),
          );
        }
        break;
      }
      case "code": {
        const rendered = visual(t.lang ?? "", t.text, refs, width - 2);
        lines.push(
          ...(rendered ?? plainText(t.text).split("\n")).map(
            (row) => paint.dim("│ ") + row,
          ),
        );
        break;
      }
      case "hr":
        lines.push(paint.dim("─".repeat(Math.max(1, Math.min(width, 48)))));
        break;
      default:
        lines.push(...inline([t], refs).split("\n"));
    }
  }
  return lines;
}
export function reply(text: string, refs: References, width: number) {
  const tokens = Lexer.lex(text.trimEnd());
  const trailing: string[] = [];
  while (tokens.length) {
    const t = tokens.at(-1)!;
    if (t.type === "space") {
      tokens.pop();
      continue;
    }
    if (
      t.type !== "paragraph" ||
      !t.tokens?.every((c: Token) => c.type === "text" || c.type === "br")
    )
      break;
    const group = t.raw
      .trim()
      .split(/\r?\n/)
      .map((s: string) => s.trim());
    if (!group.every((line: string) => /^\{\{prompt:[^{}]*\}\}$/.test(line)))
      break;
    trailing.unshift(...group);
    tokens.pop();
  }
  return {
    lines: blocks(tokens, refs, width),
    prompts: replyPrompts(trailing),
  };
}
