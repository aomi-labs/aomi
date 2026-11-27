"use client";

import { CodeIcon, TerminalIcon } from "@/icons/ui-icons";
import type { AomiConnectionKind } from "@aomi-labs/client";
import { AomiMark } from "@/ui/aomi-mark";
import {
  ClaudeMark,
  CursorMark,
  McpMark,
  OpenAIMark,
  TelegramMark,
} from "@/wallet/wallet-brands";

/**
 * A connection's mark: Aomi, Telegram, a known AI client, any other MCP
 * client, a terminal, or code for an agent.
 */
export function ConnectionMark({
  kind,
  name,
  size = 20,
}: {
  kind: AomiConnectionKind;
  name: string;
  size?: number;
}) {
  const mark =
    kind === "portal" ? (
      <AomiMark size={size - 2} className="text-aomi-fg" />
    ) : kind === "telegram" ? (
      <TelegramMark size={size} />
    ) : kind === "cli" ? (
      <TerminalIcon size={size - 2} className="text-aomi-fg" />
    ) : /claude/i.test(name) ? (
      <ClaudeMark size={size} />
    ) : /codex|openai|chatgpt/i.test(name) ? (
      <OpenAIMark size={size} className="text-aomi-fg" />
    ) : /cursor/i.test(name) ? (
      <CursorMark size={size} className="text-aomi-fg" />
    ) : kind === "ai" ? (
      <McpMark size={size - 2} className="text-aomi-fg" />
    ) : (
      <CodeIcon size={size - 2} className="text-aomi-fg" />
    );
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center"
      style={{ width: size + 12, height: size + 12 }}
    >
      {mark}
    </span>
  );
}
