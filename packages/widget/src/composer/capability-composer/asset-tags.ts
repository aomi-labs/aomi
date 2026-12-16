import type { CapabilityHint } from "@aomi-labs/client";
import type { PickerItem } from "./model";
import { positionItemFromHint } from "./positions";
import { tokenItemFromHint } from "./tokens";

// Edits and copies must agree about which holdings a displayed tag represents.
export function assetTags(hints: readonly CapabilityHint[]) {
  const scoped = hints.some((hint) => hint.kind === "chain");
  const byToken = new Map<string, PickerItem[]>();
  for (const hint of hints) {
    if (hint.kind !== "position" && hint.kind !== "token") continue;
    const item =
      hint.kind === "token"
        ? tokenItemFromHint(hint, scoped)
        : positionItemFromHint(hint);
    item.tagPositions = hint.tagPositions;
    const token = item.kind === "token" ? `$${item.label}` : `◆ ${item.label}`;
    const matches = byToken.get(token) ?? [];
    matches.push(item);
    byToken.set(token, matches);
  }
  // One market chip can expand to several holder hints.
  for (const [token, matches] of byToken) {
    if (matches[0]?.kind !== "position" || matches.length < 2) continue;
    const markets = new Map<string, PickerItem>();
    for (const item of matches) {
      const key = item.id.includes("/")
        ? item.id.slice(0, item.id.lastIndexOf("/"))
        : item.id;
      const member = { id: item.id, ownership: item.ownership };
      const members = markets.get(key)?.positionMembers;
      if (members) members.push(member);
      else markets.set(key, { ...item, positionMembers: [member] });
    }
    byToken.set(token, [...markets.values()]);
  }
  for (const [token, matches] of byToken) {
    if (
      matches.length < 2 ||
      !matches.every((item) => item.tagPositions?.length)
    )
      continue;
    const ordered = matches
      .flatMap((item) => item.tagPositions!.map((index) => ({ index, item })))
      .sort((a, b) => a.index - b.index);
    if (ordered.every(({ index }, i) => index === i + 1))
      byToken.set(
        token,
        ordered.map(({ item }) => item),
      );
  }
  return byToken;
}

export function takeTag(byToken: Map<string, PickerItem[]>, token: string) {
  const matches = byToken.get(token);
  return matches && matches.length > 1 ? matches.shift() : matches?.[0];
}
