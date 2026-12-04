import type { TraceToolPart } from "./types";

/** The host tool that pages through a tool output it shortened for the model. */
export const READ_OUTPUT_TOOL = "read_tool_output";

/** Its name alone, or with an agent or namespace prefix. */
export const isReadOutputTool = (toolName: string): boolean =>
  toolName
    .toLowerCase()
    .split(/::|[.:/]/)
    .at(-1)
    ?.trim() === READ_OUTPUT_TOOL;

type Json = Record<string, unknown>;

const record = (value: unknown): Json | null => {
  if (typeof value === "string") {
    try {
      return record(JSON.parse(value));
    } catch {
      return null;
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : null;
};

const str = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const readArgs = (part: TraceToolPart): Json =>
  record(part.args) ?? record(part.argsText) ?? {};

/** The saved-output id a read names: in its args once they stream in, else in its result. */
export const readOutputId = (part: TraceToolPart): string | undefined =>
  str(readArgs(part).id) ?? str(record(part.result)?.id);

/** One answered page, in the shape `read_tool_output` returns. */
type Page = {
  pointer?: string;
  grep?: string;
  error?: string;
  hint?: string;
  offset: number;
  next?: number;
  eof: boolean;
  /** Characters (text) or items (list) in the view being paged. */
  total?: number;
  unit: "chars" | "items" | "value";
  slice: unknown;
};

const toPage = (part: TraceToolPart): Page | null => {
  const result = record(part.result);
  if (!result) return null;
  const args = readArgs(part);
  const totalChars = num(result.total_chars);
  return {
    pointer: str(result.pointer) ?? str(args.pointer),
    grep: str(args.grep),
    error: str(result.error),
    hint: str(result.hint),
    offset: num(result.offset) ?? 0,
    next: num(result.next_offset),
    eof: result.eof === true,
    total: totalChars ?? num(result.total),
    unit:
      totalChars !== undefined
        ? "chars"
        : Array.isArray(result.slice)
          ? "items"
          : "value",
    slice: result.slice,
  };
};

const viewOf = (page: Page) => `${page.pointer ?? ""}\u0000${page.grep ?? ""}`;

/**
 * Re-indents JSON text that may be cut off mid-way, as a partial page is.
 * Only structure outside strings is touched, so a cut never corrupts values.
 */
const indentJson = (text: string): string => {
  let out = "";
  let depth = 0;
  let inString = false;
  let escaped = false;
  const newline = () => `\n${"  ".repeat(Math.max(0, depth))}`;
  for (const c of text) {
    if (inString) {
      out += c;
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
    } else if (c === "{" || c === "[") {
      depth += 1;
      out += c + newline();
    } else if (c === "}" || c === "]") {
      depth -= 1;
      out += newline() + c;
    } else if (c === ",") {
      out += c + newline();
    } else if (c === ":") {
      out += ": ";
    } else if (!/\s/.test(c)) {
      out += c;
    }
  }
  return out;
};

const pretty = (text: string): string => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return /^\s*[[{]/.test(text) ? indentJson(text) : text;
  }
};

/** Pages of one view stitched back together, in offset order. */
const stitch = (pages: Page[]): string => {
  const sorted = [...pages].sort((a, b) => a.offset - b.offset);
  if (sorted[0].unit === "items") {
    const items = new Map<number, unknown>();
    for (const page of sorted) {
      for (const entry of page.slice as unknown[]) {
        const item = record(entry);
        if (item && typeof item.index === "number")
          items.set(item.index, item.item);
      }
    }
    return JSON.stringify([...items.values()], null, 2);
  }
  if (sorted[0].unit === "value")
    return JSON.stringify(sorted[0].slice, null, 2);
  let text = "";
  let reach = sorted[0].offset;
  for (const page of sorted) {
    // Offsets count code points, as the host does, not UTF-16 units.
    const chars = Array.from(typeof page.slice === "string" ? page.slice : "");
    if (page.offset > reach) text += "\n…\n";
    text += chars.slice(Math.max(0, reach - page.offset)).join("");
    reach = Math.max(reach, page.offset + chars.length);
  }
  // JSON reads far better re-indented than as one long line, even cut off.
  return sorted[0].offset === 0 ? pretty(text) : text;
};

/** What the model actually read, rather than the paging envelopes around it. */
export const readOutputDetail = (
  parts: readonly TraceToolPart[],
): string | undefined => {
  const pages = parts.map(toPage).filter((page): page is Page => page !== null);
  if (pages.length === 0) return undefined;
  const views = new Map<string, Page[]>();
  for (const page of pages) {
    if (page.error) continue;
    const key = viewOf(page);
    views.set(key, [...(views.get(key) ?? []), page]);
  }
  if (views.size === 0) {
    const last = pages[pages.length - 1];
    return last.hint ?? last.error;
  }
  return [...views.values()]
    .map((view) => {
      const { pointer, grep } = view[0];
      const label = [pointer, grep && `matching “${grep}”`]
        .filter(Boolean)
        .join(" · ");
      const body = stitch(view);
      return views.size > 1 && label ? `${label}\n${body}` : body;
    })
    .join("\n\n");
};
