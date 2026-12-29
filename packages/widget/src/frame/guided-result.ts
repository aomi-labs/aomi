/** The summary is a bounded, plain-text prefix. Everything below it stays
 * ordinary reply Markdown with the usual references, charts and permissions.
 * A status describes the answer only. It never authorizes an action. */
export function guidedResult(source: string) {
  const match =
    /^\s*<!-- outcome:(found|partial|blocked|failed) -->\s*\n## ([^\r\n]{1,100})\r?\n(?:[ \t]*\r?\n)?- ([^\r\n]{1,140})\r?\n- ([^\r\n]{1,140})(?=\r?\n\s*\r?\n|\s*$)/u.exec(
      source,
    );
  if (!match) return;
  const [, status, title, first, second] = match;
  const lines = [title!, first!, second!].map((s) => s.trim());
  if (lines.some((s) => !s || /[{}<>\[\]*`\p{Cc}\p{Cf}]/u.test(s))) return;
  return {
    status: status as "found" | "partial" | "blocked" | "failed",
    headline: lines[0]!,
    facts: lines.slice(1),
    details: source.slice(match[0].length).replace(/^(?:[ \t]*\r?\n)+/u, ""),
  };
}
