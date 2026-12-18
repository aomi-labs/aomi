/** Suggestions are plain text. The renderer must first isolate trailing paragraphs. */
export function replyPrompts(lines: readonly string[]) {
  const prompts = new Set<string>();
  for (const line of lines) {
    if (!/^\{\{prompt:[^{}]*\}\}$/.test(line)) continue;
    const payload = line.slice("{{prompt:".length, -2);
    if (
      !/^[^{}|]{1,48}(?:\|[^{}|]{1,160})?$/u.test(payload) ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]|https?:\/\//iu.test(payload)
    )
      continue;
    const parts = payload.split("|").map((s) => s.trim());
    if (parts.every(Boolean)) prompts.add(parts.join("|"));
    if (prompts.size === 3) break;
  }
  return [...prompts];
}
