import { expect, it } from "vitest";
import { AI_APPS, aiApp, COMPANIES, mcpAddress, type AiAppId } from "./ai-apps";

const ids = Object.keys(AI_APPS) as AiAppId[];

it.each([
  ["https://aomi.chat", "https://mcp.aomi.dev/"],
  ["https://staging.aomi.chat", "https://mcp-staging.aomi.dev/"],
  ["https://rc.aomi.chat", "https://mcp-rc.aomi.dev/"],
  ["http://localhost:3000", "http://localhost:3000/v1/mcp"],
])("sets every app up with the MCP server of %s", (origin, address) => {
  expect(mcpAddress(origin)).toBe(address);
  for (const id of ids) {
    const { copy, code, href = "" } = aiApp(id).mcp(address);
    const query = new URL(href || "https://none.example").searchParams;
    const config = query.get("config");
    const carried = [
      copy,
      code?.join(" "),
      query.get("connectorUrl"),
      config && JSON.parse(atob(config)).url,
    ].filter(Boolean);
    expect(carried, id).toHaveLength(1);
    expect(carried[0], id).toContain(address);
  }
});

it("lists every app under one company", () => {
  expect(COMPANIES.flatMap(({ apps }) => apps)).toEqual(ids);
});

it("writes each command on one line", () => {
  const command = (id: AiAppId) =>
    aiApp(id).mcp("https://mcp.aomi.dev/").code?.join(" ");
  expect(command("claude-code")).toBe(
    "claude mcp add --transport http --scope user aomi https://mcp.aomi.dev/ && claude mcp login aomi",
  );
  expect(command("codex")).toBe(
    "codex mcp add aomi --url https://mcp.aomi.dev/",
  );
  expect(command("hermes")).toBe(
    "hermes mcp add aomi --url https://mcp.aomi.dev/ --auth oauth && hermes mcp login aomi",
  );
});
