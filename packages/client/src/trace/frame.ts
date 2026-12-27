// A display boundary, never a Markdown rewrite. Render the original source
// through the normal parser, including its link and reference validation.
export function replyFrame(text: string, from: number, budget: number) {
  let i = from;
  while (i < text.length && budget-- > 0) {
    if (!i || text[i - 1] === "\n") {
      const end = blockEnd(text, i);
      if (end === undefined) break;
      if (end > i) {
        i = end;
        continue;
      }
    }
    if (text[i] === "{") {
      if (i + 1 === text.length) break;
      if (text[i + 1] === "{") {
        // Match the reference grammar's 240-character bound, including
        // a closing delimiter split between two events.
        let j = i + 2;
        const delimiter = text.startsWith("prompt:", j) ? /[{}\r\n]/ : /[{}\s]/;
        while (j < text.length && j - i <= 242 && !delimiter.test(text[j]!))
          j++;
        if (j === text.length || (text[j] === "}" && j + 1 === text.length))
          break;
        if (text.startsWith("}}", j)) {
          i = j + 2;
          continue;
        }
      }
    }
    if (text[i] === "[") {
      const end = linkEnd(text, i);
      if (end === undefined) break;
      i = end;
      continue;
    }
    // GFM auto-links bare URLs. A partial destination must not be clickable.
    if (text[i] === "h" && (!i || /[\s(<]/.test(text[i - 1]!))) {
      const url = text.slice(i, i + 2049);
      if ("https://".startsWith(url) || "http://".startsWith(url)) break;
      const match = /^https?:\/\/[^\s<>]*/.exec(url);
      if (match && match[0].length <= 2048) {
        if (i + match[0].length === text.length) break;
        i += match[0].length;
        continue;
      }
    }
    const point = text.codePointAt(i)!;
    if (point >= 0xd800 && point <= 0xdbff && i + 1 === text.length) break;
    i += point > 0xffff ? 2 : 1;
  }
  return text.slice(0, i);
}

// A line's opening marker (`##`, `-`, `1.`, a fence) says nothing on its own,
// and a table's lines are bare pipes until its second one is there. Such a
// line shows once it can be read: `undefined` while it can't, `start` when it
// needs no wait.
function blockEnd(text: string, start: number) {
  const stop = text.indexOf("\n", start);
  const line = text.slice(start, stop < 0 ? undefined : stop);
  if (/^ {0,3}(`{3}|~{3})/.test(line)) return stop < 0 ? undefined : stop + 1;
  if (
    stop < 0 &&
    /^\s*(#{1,6}|[-+*>]|\d{1,3}[.)]?|`{1,2}|~{1,2}) ?$/.test(line)
  )
    return undefined;
  if (!/^ {0,3}\|/.test(line)) return start;
  if (stop < 0) return line.length > 2048 ? start : undefined;
  if (/\n {0,3}\|[^\n]*\n$/.test(text.slice(0, start))) return stop + 1;
  const next = text.indexOf("\n", stop + 1);
  const under = text.slice(stop + 1, next < 0 ? undefined : next);
  if (/^[ |:-]*$/.test(under)) return next < 0 ? undefined : next + 1;
  return stop + 1;
}

const FENCE = /^ {0,3}(?:`{3}|~{3}).*$/gm;

/**
 * A frame ends anywhere, so its last words can stand inside bold text or code
 * that is still open. Close it, so the reader sees the style and never the
 * markers.
 */
export function closeFrame(frame: string) {
  if ((frame.match(FENCE)?.length ?? 0) % 2) return frame;
  const block = frame.slice(frame.lastIndexOf("\n\n") + 1);
  const open: string[] = [];
  let ticks = "";
  for (const [mark, at] of [...block.matchAll(/\\.|`+|\*{1,3}|~~/g)].map(
    (m) => [m[0], m.index] as const,
  )) {
    if (mark[0] === "\\") continue;
    if (mark[0] === "`") {
      if (!ticks) ticks = mark;
      else if (ticks === mark) ticks = "";
      continue;
    }
    if (ticks) continue;
    const before = block[at - 1] ?? " ";
    const after = block[at + mark.length] ?? "";
    if (open.at(-1) === mark && /\S/.test(before)) open.pop();
    // A marker opens only before a word: `2 * 3` and a list's `*` are text.
    else if (!after || /\S/.test(after)) open.push(mark);
  }
  if (ticks) open.push(ticks);
  if (!open.length) return frame;
  const [, words, space] = /^([^]*?)(\s*)$/.exec(frame)!;
  let shown = words!;
  // Nothing stands inside the last ones yet.
  while (open.length && shown.endsWith(open.at(-1)!))
    shown = shown.slice(0, -open.pop()!.length);
  return shown + open.reverse().join("") + space;
}

// Wait for both the label and destination. Bound ambiguous prose (e.g.
// an unmatched bracket) to one line, and allow nested or escaped delimiters.
function linkEnd(text: string, start: number) {
  let depth = 1;
  let destination = false;
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === "\n" || i - start > (destination ? 2048 : 160))
      return start + 1;
    if (text[i] === "\\") {
      i++;
      continue;
    }
    if (text[i] === (destination ? "(" : "[")) depth++;
    if (text[i] !== (destination ? ")" : "]") || --depth) continue;
    if (destination) return i + 1;
    if (i + 1 === text.length) return undefined;
    if (text[i + 1] !== "(") return start + 1;
    destination = true;
    depth = 1;
    i++;
  }
  return undefined;
}
