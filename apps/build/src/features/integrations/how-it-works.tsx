// How Telegram bots work, folded away: numbered steps, and a Telegram-styled
// picture of the real BotFather /setcommands exchange.

import { cn } from "@aomi-labs/widget";
import { Disclosure } from "@aomi-labs/widget/controls";
import {
  ArrowSquareOutIcon,
  CopyIcon,
  RobotIcon,
  SealCheckIcon,
} from "@aomi-labs/widget/icons";
import { useState, type ReactNode } from "react";

/** The /setcommands list we tell builders to paste into BotFather: exactly
 *  the commands the bot handles itself (the Telegram crate's panels, and the
 *  reserved list the backend refuses as custom commands). Custom commands a
 *  builder adds to their bot are theirs to advertise. */
export function botfatherCommands(): string {
  return [
    "start - Start the bot",
    "help - Show what the bot can do",
    "wallet - Connect or manage wallet",
    "transactions - Review transactions",
    "sign - Sign a pending action",
  ].join("\n");
}

/** Mimics Telegram's dark chat with BotFather — deliberately hardcoded
 *  Telegram colors (not theme tokens) so it reads as a real chat screenshot
 *  in both light and dark mode. */
function BotFatherGuide({ commands }: { commands: string }) {
  const [copied, setCopied] = useState(false);

  const incoming =
    "w-fit max-w-[80%] rounded-shell rounded-bl-control bg-[#182533] px-3.5 py-2 text-[#f5f5f5]";
  const outgoing =
    "ml-auto w-fit max-w-[80%] rounded-shell rounded-br-control bg-[#2b5278] px-3.5 py-2 text-[#f5f5f5]";

  return (
    <div className="rounded-control type-meta overflow-hidden bg-[#0e1621]">
      <div className="flex items-center gap-3 bg-[#17212b] px-4 py-2.5">
        <span className="flex size-8 items-center justify-center rounded-full bg-[#3390ec]">
          <RobotIcon className="size-4.5 text-white" aria-hidden />
        </span>
        <div>
          <div className="type-meta flex items-center gap-1 font-medium text-white">
            BotFather
            <SealCheckIcon
              className="size-3.5 fill-[#3390ec] text-[#17212b]"
              aria-hidden
            />
          </div>
          <div className="type-label text-[#6d7f8f]">bot</div>
        </div>
      </div>
      <div className="space-y-2 px-4 py-4">
        <div className={cn(outgoing, "font-mono")}>/setcommands</div>
        <div className={incoming}>
          Choose a bot to change the list of commands.
        </div>
        <div className={cn(outgoing, "font-mono")}>@your_bot</div>
        <div className={incoming}>
          OK. Send me a list of commands for your bot. Please use this format:
          <br />
          <span className="font-mono">command1 - Description</span>
        </div>
        <div className={cn(outgoing, "relative max-w-[85%] py-2.5")}>
          <pre className="type-address leading-5">{commands}</pre>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(commands);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            }}
            className="type-label absolute -top-2 -right-2 flex h-6 items-center gap-1 rounded-full border border-[#26343f] bg-[#17212b] px-2 text-white hover:bg-[#1f2c38]"
          >
            <CopyIcon className="size-2.5" aria-hidden />
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <div className={incoming}>Success! Command list updated.</div>
      </div>
    </div>
  );
}

export function TelegramHowItWorks({ defaultOpen }: { defaultOpen: boolean }) {
  const steps: { title: ReactNode; body: ReactNode }[] = [
    {
      title: "Create a bot in BotFather",
      body: (
        <>
          In Telegram, message @BotFather, send /newbot, and copy the token it
          returns.{" "}
          <a
            href="https://core.telegram.org/bots#how-do-i-create-a-bot"
            target="_blank"
            rel="noreferrer"
            className="text-aomi-fg inline-flex items-center gap-1 underline underline-offset-4"
          >
            BotFather guide
            <ArrowSquareOutIcon className="size-3" aria-hidden />
          </a>
        </>
      ),
    },
    {
      title: "Add it here",
      body: "Paste the token and pick its agent. We check it with Telegram and connect the bot.",
    },
    {
      title: "Users just chat",
      body: "Anyone who messages your bot uses their own Aomi identity, wallets and chats. New chats run on the bot’s agent.",
    },
    {
      title: "Users choose how their agent signs",
      body: "Users enable autonomous signing for their own wallet in the Aomi Wallet Mini App. Once they approve the one-time permit, the agent can trade without asking for each transaction.",
    },
    {
      title: "Optional: make slash commands visible",
      body: "Send /setcommands to BotFather as shown here, so commands like /wallet and /transactions autocomplete in Telegram.",
    },
  ];
  return (
    <section className="border-aomi-border rounded-card border">
      <Disclosure
        title={<h2 className="type-row flex-1">How Telegram bots work</h2>}
        defaultOpen={defaultOpen}
        className="rounded-card min-h-12 px-4"
      >
        <div className="grid gap-8 px-4 pt-2 pb-5 lg:grid-cols-2 lg:gap-10">
          <ol className="space-y-5">
            {steps.map((step, index) => (
              <li key={index} className="flex gap-3">
                <span className="bg-aomi-surface-2 text-aomi-fg type-label flex size-6 shrink-0 items-center justify-center rounded-full font-semibold">
                  {index + 1}
                </span>
                <div className="space-y-1 pt-0.5">
                  <h3 className="text-aomi-fg type-meta font-medium">
                    {step.title}
                  </h3>
                  <p className="text-aomi-muted type-meta leading-5">
                    {step.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <BotFatherGuide commands={botfatherCommands()} />
        </div>
      </Disclosure>
    </section>
  );
}
