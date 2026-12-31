"use client";

import { cn } from "@/lib/cn";
import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { useState, type ReactNode } from "react";
import { ArrowSquareOutIcon } from "@/icons/ui-icons";
import type { AomiConnectionKind } from "@aomi-labs/client";
import { aomiButton } from "@/ui/aomi/button";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { ListGroup } from "@/ui/aomi/list-group";
import { SectionHeader } from "@/ui/aomi/section-header";
import {
  ChoiceRow,
  FootnoteLink,
  SheetFootnote,
} from "@/wallet/picker/sheet-parts";
import { approvesWhere, useAlerts } from "./use-alerts";
import { ConnectionMark } from "./connection-mark";
import { CopyButton } from "@/ui/aomi/copy-button";

type Agent = {
  name: string;
  kind: AomiConnectionKind;
  description?: string;
  instructions?: string;
};

const AI_CLIENTS: Agent[] = [
  {
    name: "ChatGPT",
    kind: "ai",
    instructions:
      "In ChatGPT settings, add a custom MCP server. Paste the URL and select OAuth. For a managed app, ask an admin to approve Aomi or refresh outdated tools.",
  },
  {
    name: "Claude",
    kind: "ai",
    instructions:
      "In Customize → Connectors, choose Add → Custom → Web. Name it Aomi and paste the server URL.",
  },
  { name: "Codex", kind: "ai" },
  { name: "Cursor", kind: "ai" },
  {
    name: "Other MCP client",
    kind: "ai",
    description: "Any agent that speaks MCP",
  },
];
const MORE: Agent[] = [
  { name: "Telegram", kind: "telegram", description: "Any Aomi bot" },
  { name: "Terminal", kind: "cli", description: "Aomi CLI" },
  { name: "Your own app", kind: "app", description: "SDK" },
];

const MCP_GUIDE = "https://aomi.dev/docs/guides/mcp";

const MCP_ORIGINS: Record<string, string> = {
  "https://aomi.chat": "https://mcp.aomi.dev",
  "https://staging.aomi.chat": "https://mcp-staging.aomi.dev",
  "https://rc.aomi.chat": "https://mcp-rc.aomi.dev",
};

const SDK_GUIDE = "https://aomi.dev/docs/reference/sdk";

/** A value to paste somewhere else, with its copy button. */
function CopyRow({ value }: { value: string }) {
  return (
    <div className="rounded-control bg-aomi-surface-2 type-address flex w-full items-center gap-2 py-1 pr-1 pl-2.5">
      <span className="min-w-0 flex-1 truncate" title={value}>
        {value}
      </span>
      <CopyButton value={value} label={`Copy ${value}`} />
    </div>
  );
}

function GuideLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`${aomiButton({ variant: "secondary", size: "lg" })} w-full`}
    >
      {children}
      <ArrowSquareOutIcon />
    </a>
  );
}

/**
 * Settings › Connections › Add: the wallet popup's choose step with apps
 * instead of wallets, then one screen per app in the same sheet.
 */
export function ConnectAppSheet({ onClose }: { onClose: () => void }) {
  const [app, setAgent] = useState<Agent | null>(null);
  const { alerts, link } = useAlerts();
  const back = (
    <FootnoteLink onClick={() => setAgent(null)}>
      Choose another app
    </FootnoteLink>
  );
  const row = (choice: Agent) => (
    <ChoiceRow
      key={choice.name}
      leading={<ConnectionMark kind={choice.kind} name={choice.name} />}
      title={choice.name}
      description={choice.description}
      onClick={() => setAgent(choice)}
    />
  );

  if (!app)
    return (
      <SheetStack depth={0} onClose={onClose}>
        <SheetHeader title="Connect an app" onClose={onClose} />
        <div className={sheetBody}>
          <section className="flex flex-col gap-2">
            <SectionHeader title="AI clients" detail="Over MCP" />
            <ListGroup>{AI_CLIENTS.map(row)}</ListGroup>
          </section>
          <section className="flex flex-col gap-2">
            <SectionHeader title="More" />
            <ListGroup>{MORE.map(row)}</ListGroup>
          </section>
          <SheetFootnote>New connections ask before every trade.</SheetFootnote>
        </div>
      </SheetStack>
    );

  const other = app.name === "Other MCP client";
  const screen =
    app.kind === "ai"
      ? {
          title: other ? "Connect an MCP client" : `Connect ${app.name}`,
          description:
            app.instructions ??
            `Add Aomi’s MCP server in ${other ? "your client" : app.name}.`,
          body: (
            <>
              <CopyRow
                value={
                  new URL(
                    MCP_ORIGINS[window.location.origin] ?? "/v1/mcp",
                    window.location.origin,
                  ).href
                }
              />
              <GuideLink href={MCP_GUIDE}>Open the setup guide</GuideLink>
            </>
          ),
          footnote: (
            <>
              {other ? "Your client" : app.name} opens Aomi to sign in. · {back}
            </>
          ),
        }
      : app.kind === "cli"
        ? {
            title: "Connect a terminal",
            description: "Install the CLI, then sign in.",
            body: (
              <>
                <CopyRow value="npm i -g @aomi-labs/cli" />
                <CopyRow value="aomi account login" />
              </>
            ),
            footnote: <>It opens this site to confirm a code. · {back}</>,
          }
        : app.kind === "telegram"
          ? {
              title: "Connect Telegram",
              description:
                link && !alerts?.connected
                  ? "Get workflow alerts and approval requests in Telegram."
                  : "Send /link to any Aomi bot.",
              body: (
                <>
                  {link && alerts && !alerts.connected ? (
                    <>
                      <a {...link} className={aomiButton({ size: "lg" })}>
                        Open the Aomi bot
                      </a>
                      <p className="type-meta text-aomi-muted text-center empty:hidden">
                        {approvesWhere(alerts)}
                      </p>
                      <p className="type-control text-center">
                        To connect another bot, send it /link and confirm in
                        Aomi.
                      </p>
                    </>
                  ) : (
                    <p className="type-control text-center">
                      The bot sends you a button back here to confirm.
                    </p>
                  )}
                </>
              ),
              footnote: back,
            }
          : {
              title: "Connect your own app",
              description: "Sign in to Aomi from the SDK.",
              body: <GuideLink href={SDK_GUIDE}>Open the SDK guide</GuideLink>,
              footnote: back,
            };

  return (
    <SheetStack depth={1} onClose={onClose}>
      <SheetHeader
        title={screen.title}
        description={screen.description}
        onClose={onClose}
      />
      <div className={cn(sheetBody, "items-center")}>
        <ConnectionMark kind={app.kind} name={app.name} size={36} />
        {screen.body}
        <SheetFootnote>{screen.footnote}</SheetFootnote>
      </div>
    </SheetStack>
  );
}
