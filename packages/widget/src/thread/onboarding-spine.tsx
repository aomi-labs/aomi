import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useThread, useThreadRuntime } from "@assistant-ui/react";
import type {
  OpeningChoice,
  OpeningTemplate,
  OpeningThesis,
} from "@/frame/onboarding";
import { ArrowRightIcon } from "@/icons/ui-icons";
import { AssistantMessageRow } from "./assistant-message-row";

// The onboarding spine: a card's two questions (view, then size) asked from
// the template the edge validated, with no model turn until both are picked.
// "Help me decide" is a read-only research turn, after which the open
// question comes back. Anything the person types is their own intent: it
// ends the spine rather than trapping it in the old questions.

type Step = "thesis" | "size";
type Said = { role: "user" | "assistant"; text: string; step?: Step };

type Spine = {
  prompt: string;
  template: OpeningTemplate;
  step: Step;
  thesis?: OpeningThesis;
  helps: number;
};

type SpineApi = {
  spine?: Spine;
  /** What was said before the thread had messages, kept as history. */
  log: readonly Said[];
  /** What was said since the last thread message, shown with the question. */
  tail: readonly Said[];
  /** Starts a card's spine. False when the template cannot be used. */
  start: (prompt: string, template: OpeningTemplate | undefined) => boolean;
  pick: (choice: OpeningChoice) => void;
  help: () => void;
  /** The open question may show now. */
  asking: boolean;
  /**
   * What to show in place of a message the spine composed: Aomi's question
   * and the visitor's short answer. Undefined for anything the visitor typed.
   */
  stands: (text: string) => readonly Said[] | undefined;
};

const SpineContext = createContext<SpineApi | undefined>(undefined);
export const useOnboardingSpine = () => useContext(SpineContext);

const usable = (template: OpeningTemplate | undefined, now: number) =>
  Boolean(
    template &&
    Date.parse(template.expiresAt) > now &&
    template.thesis.options.length > 1 &&
    template.size.options.length > 0 &&
    template.thesis.options.every((option) => option.ask.includes("{size}")),
  );

const choiceText = ({ label, context }: OpeningChoice) =>
  context ? `${label} (${context})` : label;

// The model sees no earlier turns for the spine, so the help message carries
// the card's ask, any view already taken, and the live options in full.
function helpText({ prompt, template, step, thesis }: Spine) {
  const { question, options } =
    step === "thesis" ? template.thesis : template.size;
  return [
    `Help me decide on: "${prompt}".`,
    thesis && `I'm leaning ${choiceText(thesis)}.`,
    `${question} Options: ${options.map(choiceText).join("; ")}.`,
    `Source: ${template.news.source}, ${template.news.at}.`,
    "Research only, don't make a plan yet.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function OnboardingSpineProvider({ children }: { children: ReactNode }) {
  const thread = useThreadRuntime();
  const count = useThread((state) => state.messages.length);
  const users = useThread(
    (state) => state.messages.filter((m) => m.role === "user").length,
  );
  const idle = useThread(
    (state) => !state.isRunning && !state.isLoading && !state.isDisabled,
  );
  const [spine, setSpine] = useState<Spine>();
  const [said, setSaid] = useState<(Said & { at: number })[]>([]);
  const sending = useRef<"pick" | "help" | undefined>(undefined);
  const [standIns, setStandIns] = useState<Record<string, readonly Said[]>>({});
  const seen = useRef(users);

  // A user message the spine did not send is a detour. A new or switched
  // chat (fewer messages than before) drops the spine and its history.
  useEffect(() => {
    const before = seen.current;
    seen.current = users;
    if (users < before) {
      setSpine(undefined);
      setSaid([]);
      setStandIns({});
      return;
    }
    if (users === before) return;
    const sent = sending.current;
    sending.current = undefined;
    if (sent === "help")
      setSpine((current) =>
        current ? { ...current, helps: current.helps + 1 } : current,
      );
    else if (!sent) setSpine(undefined);
  }, [users]);

  const say = useCallback(
    (row: Said, at: number) => setSaid((rows) => [...rows, { ...row, at }]),
    [],
  );

  const start = useCallback(
    (prompt: string, template: OpeningTemplate | undefined) => {
      if (!template || !usable(template, Date.now())) return false;
      setSpine({ prompt, template, step: "thesis", helps: 0 });
      say({ role: "user", text: prompt }, count);
      return true;
    },
    [count, say],
  );

  // A composed message carries instructions the visitor never typed. The
  // paged view shows the exchange that led to it instead: rows said since
  // the last message (those before any message are already history), then
  // the question and the visitor's answer.
  const send = useCallback(
    (text: string, why: "pick" | "help", question: Said, answer: string) => {
      const earlier = count > 0 ? said.filter((row) => row.at === count) : [];
      setStandIns((all) => ({
        ...all,
        [text]: [...earlier, question, { role: "user", text: answer }],
      }));
      sending.current = why;
      thread.append({ role: "user", content: [{ type: "text", text }] });
    },
    [thread, count, said],
  );

  const pick = useCallback(
    (choice: OpeningChoice) => {
      if (!spine) return;
      // Live numbers have a shelf life. Past it, the card's own ask goes as
      // an ordinary message and the chat takes it from there.
      if (!usable(spine.template, Date.now())) {
        setSpine(undefined);
        thread.append({
          role: "user",
          content: [{ type: "text", text: spine.prompt }],
        });
        return;
      }
      const question =
        spine.step === "thesis"
          ? spine.template.thesis.question
          : spine.template.size.question;
      const asked: Said = {
        role: "assistant",
        text: question,
        step: spine.step,
      };
      if (spine.step === "thesis") {
        say(asked, count);
        say({ role: "user", text: choice.label }, count);
        setSpine({ ...spine, step: "size", thesis: choice as OpeningThesis });
        return;
      }
      const ask = spine.thesis!.ask.replaceAll("{size}", choice.label);
      setSpine(undefined);
      send(ask, "pick", asked, choice.label);
    },
    [spine, count, say, send, thread],
  );

  const help = useCallback(() => {
    if (!spine) return;
    const question =
      spine.step === "thesis"
        ? spine.template.thesis.question
        : spine.template.size.question;
    send(
      helpText(spine),
      "help",
      { role: "assistant", text: question, step: spine.step },
      "Help me decide",
    );
  }, [spine, send]);

  const value = useMemo<SpineApi>(
    () => ({
      spine,
      log: said.filter((row) => row.at === 0),
      tail: count > 0 ? said.filter((row) => row.at === count) : [],
      start,
      pick,
      help,
      asking: Boolean(spine && idle),
      stands: (text: string) => standIns[text],
    }),
    [spine, said, count, start, pick, help, idle, standIns],
  );
  return (
    <SpineContext.Provider value={value}>{children}</SpineContext.Provider>
  );
}

function SaidRow({ row }: { row: Said }) {
  if (row.role === "assistant")
    return (
      <div className="mx-auto w-full max-w-[var(--thread-max-width)] py-4">
        <AssistantMessageRow showMark>
          <p className="type-body m-0">{row.text}</p>
        </AssistantMessageRow>
      </div>
    );
  return (
    <div className="mx-auto flex w-full max-w-[var(--thread-max-width)] justify-end py-4">
      <div className="aui-user-message-content bg-aomi-surface text-aomi-fg rounded-shell type-body max-w-[32rem] px-[15px] py-[11px] [overflow-wrap:anywhere]">
        {row.text}
      </div>
    </div>
  );
}

/** Rows drawn in place of a composed message. */
export function SpineRows({ rows }: { rows: readonly Said[] }) {
  return (
    <>
      {rows.map((row, i) => (
        <SaidRow key={i} row={row} />
      ))}
    </>
  );
}

/** Earlier spine rows, drawn as faded history above the current exchange. */
export function SpineHistory({ rows }: { rows: readonly Said[] }) {
  if (!rows.length) return null;
  return (
    <div className="aui-history-page">
      {rows.map((row, i) => (
        <SaidRow key={i} row={row} />
      ))}
    </div>
  );
}

/** The open question with its choices. Renders nothing when none is open. */
export function SpineQuestion() {
  const api = useOnboardingSpine();
  if (!api?.spine || !api.asking) return null;
  const { spine, pick, help } = api;
  const { question, options } =
    spine.step === "thesis" ? spine.template.thesis : spine.template.size;
  const first = spine.step === "thesis" && spine.helps === 0;
  return (
    <div
      className="aui-spine mx-auto w-full max-w-[var(--thread-max-width)] py-4"
      data-step={spine.step}
      data-first={first || undefined}
    >
      <AssistantMessageRow showMark>
        <p className="aui-spine-question m-0">{question}</p>
        <div
          className="aui-spine-choices mt-4 grid max-w-[32rem] gap-2"
          role="group"
          aria-label={question}
        >
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              className="group/prompt border-aomi-border bg-aomi-bg hover:border-aomi-accent-strong hover:bg-aomi-accent-subtle focus-visible:outline-aomi-ring rounded-control type-row flex min-h-12 w-full items-center gap-3 border py-2.5 pl-4 pr-3 text-left transition-colors focus-visible:outline-2"
              onClick={() => pick(option)}
            >
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {option.label}
              </span>
              {option.context && (
                <span className="type-meta text-aomi-muted shrink-0 font-mono tabular-nums">
                  {option.context}
                </span>
              )}
              <span
                aria-hidden="true"
                className="bg-aomi-accent-subtle text-aomi-accent-strong group-hover/prompt:bg-aomi-accent-strong group-hover/prompt:text-aomi-bg grid size-7 shrink-0 place-items-center rounded-full transition-colors"
              >
                <ArrowRightIcon className="size-3.5" />
              </span>
            </button>
          ))}
          <button
            type="button"
            className="aui-spine-help text-aomi-muted hover:text-aomi-fg focus-visible:outline-aomi-ring rounded-control type-control w-fit px-1 py-1.5 text-left underline-offset-4 transition-colors hover:underline focus-visible:outline-2"
            onClick={help}
          >
            Help me decide
          </button>
        </div>
      </AssistantMessageRow>
    </div>
  );
}

/** Before the thread has messages: the spine replaces the welcome. */
export function SpineStage() {
  const api = useOnboardingSpine();
  if (!api?.spine) return null;
  const rows = api.log;
  const current = rows.at(-1);
  return (
    <div className="aui-paged">
      <div className="aui-history">
        <SpineHistory rows={rows.slice(0, -1)} />
      </div>
      <div className="aui-exchange">
        {current && <SaidRow row={current} />}
        <SpineQuestion />
      </div>
      <div className="aui-paged-spacer" />
    </div>
  );
}

/** In the thread: rows said since the last message, then the open question. */
export function SpineTail() {
  const api = useOnboardingSpine();
  if (!api?.tail.length && !api?.asking) return null;
  return (
    <>
      {api.tail.map((row, i) => (
        <SaidRow key={i} row={row} />
      ))}
      <SpineQuestion />
    </>
  );
}
