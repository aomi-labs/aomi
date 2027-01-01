"use client";

import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useThread } from "@assistant-ui/react";
import { XIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import {
  aiApp,
  COMPANIES,
  mcpAddress,
  SKILL_URL,
  type AiAppId,
  type AppSetup,
} from "@/account/connections/ai-apps";
import { SheetContent, SheetTitle } from "@/ui/sheet";
import { aomiButton, AomiButton } from "@/ui/aomi/button";
import { CopyButton } from "@/ui/aomi/copy-button";
import { usePageFade } from "@/ui/aomi/motion";
import { Segmented } from "@/ui/aomi/segmented";
import { HermesMark } from "@/wallet/hermes-mark";
import {
  ClaudeMark,
  CursorMark,
  GrokMark,
  McpMark,
  OpenAIMark,
} from "@/wallet/wallet-brands";
import { guestQuestion } from "@/thread/guest-question";
import type { AgentRoute, Onboarding } from "./onboarding";

type OnEvent = NonNullable<Onboarding["onAgentSetup"]>;

const MARKS: Record<string, ReactNode> = {
  Claude: <ClaudeMark size={22} />,
  ChatGPT: <OpenAIMark size={22} />,
  Cursor: <CursorMark size={22} />,
  Grok: <GrokMark size={22} />,
  Hermes: <HermesMark size={26} />,
  "Another agent": <McpMark size={20} />,
};

const PANEL = "aomi-agent-setup";

/** One choice among a few: one tab stop, and the arrow keys move and select. */
function Choices<T extends string>({
  tabs,
  label,
  value,
  onChange,
  options,
  className,
  itemClassName,
}: {
  /** Tabs of the setup panel. Otherwise a radio group. */
  tabs?: boolean;
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; name: string; children?: ReactNode }[];
  className: string;
  itemClassName: string;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll("button")];
    const at = items.indexOf(event.target as HTMLButtonElement);
    const to = {
      ArrowDown: at + 1,
      ArrowRight: at + 1,
      ArrowUp: at - 1,
      ArrowLeft: at - 1,
      Home: 0,
      End: -1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = items.at(to % items.length)!;
    next.focus();
    next.click();
  };
  return (
    <div
      role={tabs ? "tablist" : "radiogroup"}
      aria-label={label}
      className={className}
      onKeyDown={onKeyDown}
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            {...(tabs
              ? { role: "tab", "aria-selected": on, "aria-controls": PANEL }
              : { role: "radio", "aria-checked": on })}
            aria-label={option.name}
            tabIndex={on ? 0 : -1}
            className={itemClassName}
            onClick={() => !on && onChange(option.value)}
          >
            {option.children ?? option.name}
          </button>
        );
      })}
    </div>
  );
}

const skillSetup = (step: string, question?: string): AppSetup => ({
  text: "Try it now from one prompt. No sign-in to start.",
  code: [
    `Set up Aomi from ${SKILL_URL}${question ? `, then answer: ${question}` : "."}`,
  ],
  action: "Copy prompt",
  done: "Prompt copied",
  steps: [step],
});

/** The main action, and what it says once it is done. Key it by what it sets
 * up: a copy that finishes after the guest moved on then says nothing. */
function SetupAction({
  setup: { code, copy = code?.join(" "), href, action, done },
  onAct,
}: {
  setup: AppSetup;
  onAct: () => void;
}) {
  const [said, say] = useState<string>();
  useEffect(() => {
    if (!said) return;
    const timer = window.setTimeout(() => say(undefined), 1800);
    return () => window.clearTimeout(timer);
  }, [said]);
  const act = async () => {
    onAct();
    try {
      if (copy) await navigator.clipboard.writeText(copy);
      say(done);
    } catch {
      say("Copy failed");
    }
  };
  const main = {
    className: cn(
      aomiButton({ variant: "primary", size: "lg" }),
      "mt-5 max-md:h-11 max-md:w-full",
      code && "md:mt-3",
    ),
    onClick: () => void act(),
    // The button keeps its width while it says what it did.
    children: (
      <span className="grid justify-items-center">
        <span className={cn("col-start-1 row-start-1", said && "invisible")}>
          {action}
        </span>
        {said && <span className="col-start-1 row-start-1">{said}</span>}
      </span>
    ),
  };
  return (
    <>
      {href ? (
        <a
          {...main}
          href={href}
          {...(href.startsWith("https:") && {
            target: "_blank",
            rel: "noopener noreferrer",
          })}
        />
      ) : (
        <button type="button" {...main} />
      )}
      <span role="status" className="sr-only">
        {said}
      </span>
    </>
  );
}

function Setup({ onEvent }: { onEvent: OnEvent }) {
  const question = useThread(({ messages }) => guestQuestion(messages));
  const [id, setApp] = useState<AiAppId>("claude");
  const [route, setRoute] = useState<AgentRoute>("mcp");

  const company = COMPANIES.find(({ apps }) => apps.includes(id))!;
  const app = aiApp(id);
  const setup =
    route === "skill" && app.skill
      ? skillSetup(app.skill, question)
      : app.mcp(mcpAddress());
  const page = `${id}:${route}`;
  const body = usePageFade<HTMLDivElement>(page);

  const pick = (next: AiAppId) => {
    setApp(next);
    setRoute("mcp");
    onEvent("app", { agent: next, route: "mcp" });
  };
  const ask = `Ask Aomi: ${question ?? "What can you help me with?"}`;
  const [before, after] = setup.text.split("use Codex");

  return (
    <div className="mt-4 md:mt-8 md:grid md:grid-cols-[minmax(11rem,18rem)_minmax(0,40rem)] md:gap-x-12 lg:gap-x-24">
      <Choices
        tabs
        label="Your AI"
        value={company.apps[0]!}
        onChange={pick}
        options={COMPANIES.map(({ name, apps }) => ({
          value: apps[0]!,
          name,
          children: (
            <>
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center",
                  name !== "Another agent" && "text-aomi-fg",
                )}
              >
                {MARKS[name]}
              </span>
              <span className="max-md:hidden">{name}</span>
            </>
          ),
        }))}
        className="flex max-md:-mx-2.5 max-md:justify-between md:-mt-1.5 md:-ml-3 md:flex-col md:gap-0.5"
        itemClassName="rounded-control text-aomi-muted hover:text-aomi-fg aria-selected:bg-aomi-surface-2 aria-selected:text-aomi-fg type-body flex h-11 items-center gap-3 text-left font-medium transition-colors max-md:w-11 max-md:justify-center md:h-[46px] md:px-3"
      />
      <div
        role="tabpanel"
        id={PANEL}
        aria-label={app.name}
        className="min-w-0 max-md:mt-5"
      >
        <div className="flex min-h-[34px] flex-wrap items-center justify-between gap-2">
          {company.apps.length > 1 ? (
            <Choices
              label="Product"
              value={id}
              onChange={pick}
              options={company.apps.map((value) => ({
                value,
                name: aiApp(value).name,
              }))}
              className="aui-agent-products type-title-page flex whitespace-nowrap"
              itemClassName="text-aomi-muted hover:text-aomi-fg aria-checked:text-aomi-fg rounded-chip transition-colors"
            />
          ) : (
            <h3 className="type-title-page">{app.name}</h3>
          )}
          {app.skill && (
            <Segmented
              label="Connect with"
              value={route}
              onChange={(next) => {
                setRoute(next);
                onEvent("route", { agent: id, route: next });
              }}
              options={[
                { value: "mcp", label: "MCP" },
                { value: "skill", label: "Skill" },
              ]}
            />
          )}
        </div>
        <div ref={body}>
          <p className="type-body text-aomi-muted mt-1.5 text-pretty max-md:text-balance">
            {before}
            {after !== undefined && (
              <>
                <button
                  type="button"
                  className="text-aomi-fg whitespace-nowrap underline underline-offset-3"
                  onClick={() => pick("codex")}
                >
                  use Codex
                </button>
                {after}
              </>
            )}
          </p>
          {setup.code && (
            <p className="type-control mt-4 font-mono leading-5 [overflow-wrap:anywhere]">
              {setup.code.map((piece, i) => (
                <span key={piece}>
                  {i > 0 && " "}
                  <span
                    className={cn(setup.code!.length > 1 && "inline-block")}
                  >
                    {piece}
                  </span>
                </span>
              ))}
            </p>
          )}
          <SetupAction
            key={page}
            setup={setup}
            onAct={() => onEvent("action", { agent: id, route })}
          />
          <ol className="aui-agent-steps type-body">
            {setup.steps.map((step, i) => (
              <li key={step}>
                {step}
                {i === 0 && setup.note && (
                  <span className="type-meta text-aomi-muted mt-0.5 block">
                    {setup.note}
                  </span>
                )}
              </li>
            ))}
            {route === "mcp" && (
              <li>
                Then paste
                <div className="mt-0.5 flex items-start gap-2">
                  <p
                    className="type-title line-clamp-3 [overflow-wrap:anywhere]"
                    title={ask}
                  >
                    {ask}
                  </p>
                  <CopyButton
                    value={ask}
                    label="Copy question"
                    className="max-md:ml-auto"
                  />
                </div>
              </li>
            )}
          </ol>
        </div>
      </div>
    </div>
  );
}

/** How a guest adds Aomi to the agent they already use, over the answer. */
export default function AgentSetup({ onEvent }: { onEvent: OnEvent }) {
  return (
    <SheetContent
      side="bottom"
      showCloseButton={false}
      aria-describedby={undefined}
      overlayClassName="bg-[color-mix(in_srgb,var(--aomi-backdrop)_45%,transparent)] backdrop-blur-none motion-reduce:animate-none!"
      className="aui-agent-setup bg-aomi-bg text-aomi-fg rounded-t-shell data-[state=open]:duration-popup data-[state=closed]:duration-popup block max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-t-0 px-5 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] outline-none motion-reduce:animate-none! md:min-h-[min(32rem,100dvh-4rem)] md:px-[max(5vw,50vw-32rem)] md:pt-10 md:pb-12"
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        // The event's target is the drawer. SheetContent takes no ref in React 18.
        (event.target as HTMLElement)
          .querySelector<HTMLElement>('[role="tab"][tabindex="0"]')
          ?.focus({ preventScroll: true });
      }}
    >
      <div className="flex items-center justify-between">
        <SheetTitle className="aui-agent-title type-display text-aomi-fg font-normal">
          Use Aomi in your agent
        </SheetTitle>
        <Dialog.Close asChild>
          <AomiButton
            variant="ghost"
            className="-mr-2.5 size-10 p-0"
            aria-label="Close"
          >
            <XIcon className="size-5" />
          </AomiButton>
        </Dialog.Close>
      </div>
      <Setup onEvent={onEvent} />
    </SheetContent>
  );
}
