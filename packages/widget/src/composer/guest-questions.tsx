import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  useComposer,
  useComposerRuntime,
  useThread,
} from "@assistant-ui/react";
import { useChatViewFlag, useOptionalAomiRuntime } from "@aomi-labs/react";
import { staysUp } from "@/frame/notification";
import { hasStories, StoriesNote, useOnboarding } from "@/frame/onboarding";
import { XIcon } from "@/icons/ui-icons";
import { guestQuestions } from "@/thread/opening-stories";
import { AomiButton } from "@/ui/aomi/button";
import { useIsomorphicLayoutEffect } from "@/ui/aomi/motion";

const PAGE = 4;
/** The least height, in pixels, that is still useful as a list. */
const LEAST = 160;

type GuestQuestion = {
  /** The composer holds a question picked from a list. It starts its own turn,
   * edited or not, and never answers or steers the current one. */
  isNew: boolean;
  /** The person's own words wait behind the picked question. */
  hasKept: boolean;
  pick: (question: string) => void;
  drop: () => void;
  /** Holds back a submit that must not go out yet. */
  guard: (event: FormEvent<HTMLFormElement>) => void;
};
const GuestQuestionContext = createContext<GuestQuestion | null>(null);
/** Null in ordinary chat. */
export const useGuestQuestion = () => useContext(GuestQuestionContext);

/** The question the page already shows, so the list can leave it out. */
export const ShownQuestion = createContext<string | undefined>(undefined);

export function GuestQuestionProvider({ children }: { children: ReactNode }) {
  const composer = useComposerRuntime();
  const runtime = useOptionalAomiRuntime();
  // Kept with the draft, so a remount can't turn the question into a follow-up.
  const [isNew, setNew] = useChatViewFlag("guest-new-question", false);
  const [kept, setKept] = useState("");
  const leaving = useRef<{ box: Element | null; stopping?: true }>(null);
  const [, check] = useReducer((n: number) => n + 1, 0);
  const working = Boolean(
    runtime?.isRunning ||
    runtime?.turnState === "processing" ||
    runtime?.turnState === "awaiting_action",
  );
  const sending = Boolean(runtime?.isSubmitting);
  const stopping = Boolean(runtime?.isStopping);
  const cancel = runtime?.cancelGeneration;

  useEffect(
    () =>
      composer.unstable_on("send", () => {
        setNew(false);
        setKept("");
      }),
    [composer, setNew],
  );

  // A guest may have one open turn, and text sent into it would join it. So
  // the question goes out only once the old turn has ended. If Stop ran and
  // the turn is still open, it failed, and the question stays here.
  useEffect(() => {
    const move = leaving.current;
    if (!move) return;
    if (stopping) move.stopping = true;
    else if (!working || move.stopping) {
      leaving.current = null;
      // The old question took its form with it, so look for the one there now.
      if (!working) move.box?.querySelector("form")?.requestSubmit();
    }
  });

  const pick = useCallback(
    (question: string) => {
      if (!isNew) setKept(composer.getState().text);
      setNew(true);
      composer.setText(question);
    },
    [composer, isNew, setNew],
  );
  const drop = useCallback(() => {
    leaving.current = null;
    setNew(false);
    setKept("");
    composer.setText(kept);
  }, [composer, kept, setNew]);
  const guard = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      if (sending || leaving.current || !composer.getState().text.trim())
        return event.preventDefault();
      if (!isNew || !working) return;
      event.preventDefault();
      leaving.current = {
        box: event.currentTarget.closest(".aui-guest-composer"),
      };
      cancel?.();
      check();
    },
    [cancel, composer, isNew, sending, working],
  );
  const hasKept = Boolean(kept.trim());
  const value = useMemo(
    () => ({ isNew, hasKept, pick, drop, guard }),
    [isNew, hasKept, pick, drop, guard],
  );
  return (
    <GuestQuestionContext.Provider value={value}>
      {children}
    </GuestQuestionContext.Provider>
  );
}

const inputIn = (node: Element | null) =>
  node?.querySelector<HTMLElement>(".aui-composer-root [role=textbox]");

/** Says that the arrow starts something new. Everything there is new on the
 * first page, so it shows there only to give the person's own words back. */
export function NewQuestionMark() {
  const guest = useGuestQuestion();
  const first = useThread((thread) => thread.messages.length === 0);
  if (!guest?.isNew || (first && !guest.hasKept)) return null;
  const label = guest.hasKept ? "Bring back my words" : "Drop this question";
  return (
    <div className="aui-new-question">
      <span role="status">New question</span>
      <AomiButton
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        title={label}
        onClick={(event) => {
          const input = inputIn(event.currentTarget.closest("form"));
          guest.drop();
          input?.focus();
        }}
      >
        <XIcon />
      </AomiButton>
    </div>
  );
}

const never = () => () => {};
/** The small line under the box, or why a message was not sent. The year is
 * the reader's own, so the server leaves the line out rather than guess, and
 * its place is kept. */
export function GuestRights() {
  const notice = useOnboarding()?.notice;
  const refusal = useOptionalAomiRuntime()?.notifications.find(staysUp);
  const year = useSyncExternalStore(
    never,
    () => new Date().getFullYear(),
    () => undefined,
  );
  if (notice || refusal)
    return (
      <div className="aui-guest-notice">
        {refusal && <span role="alert">{refusal.message}</span>}
        {notice}
      </div>
    );
  return (
    <p className="aui-guest-rights">
      {year && `© ${year} Aomi Labs. All rights reserved.`}
    </p>
  );
}

/** The guest composer: the message box, with other questions above it. */
export function GuestComposer({ children }: { children: ReactNode }) {
  const guest = useGuestQuestion()!;
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // Only a click or Tab opens the list. Focus the page moves does not.
  const tabbed = useRef(false);
  const pressed = useRef(false);
  useEffect(() => {
    const listeners = new AbortController();
    const listen = (type: string, handle: (event: Event) => void) =>
      document.addEventListener(type, handle, {
        capture: true,
        signal: listeners.signal,
      });
    const onKey = (event: Event) => {
      tabbed.current =
        event.type === "keydown" &&
        (event as globalThis.KeyboardEvent).key === "Tab";
    };
    listen("keydown", onKey);
    listen("keyup", onKey);
    // Closing gives the page its height back. Wait for the end of a press, so
    // Stop or a choice doesn't move away from under the pointer.
    let timer: number | undefined;
    const release = () => {
      pressed.current = false;
      timer = window.setTimeout(() => {
        if (!root.current?.contains(document.activeElement)) setOpen(false);
      });
    };
    listen("pointerdown", () => {
      pressed.current = true;
    });
    listen("pointerup", release);
    listen("pointercancel", release);
    return () => {
      listeners.abort();
      window.clearTimeout(timer);
    };
  }, []);
  // The editor shows the picked words a moment later, sometimes in a new form.
  // Then the cursor goes behind them.
  const settling = useRef<MutationObserver>(undefined);
  useEffect(() => () => settling.current?.disconnect(), []);
  const settle = (question: string) => {
    settling.current?.disconnect();
    settling.current = new MutationObserver((_, observer) => {
      const input = inputIn(root.current);
      if (input?.textContent !== question) return;
      observer.disconnect();
      input.focus();
      const selection = window.getSelection();
      selection?.selectAllChildren(input);
      selection?.collapseToEnd();
    });
    settling.current.observe(root.current!, { childList: true, subtree: true });
  };

  const isInput = (target: EventTarget) =>
    Boolean(inputIn(root.current)?.contains(target as Node));

  function onKeyDown(event: KeyboardEvent) {
    if (!open || event.defaultPrevented) return;
    const input = inputIn(root.current);
    if (event.key === "Escape") {
      event.preventDefault();
      if (!isInput(event.target)) input?.focus();
      return setOpen(false);
    }
    const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!by || (isInput(event.target) && input?.textContent)) return;
    // The list sits above the input, so Up from an empty input enters it.
    const stops: (Element | null | undefined)[] = [
      ...root.current!.querySelectorAll(".aui-guest-questions button"),
      input,
    ];
    const at = isInput(event.target)
      ? stops.length - 1
      : stops.indexOf(event.target as Element);
    const next = at < 0 ? undefined : stops[at + by];
    if (!next) return;
    event.preventDefault();
    (next as HTMLElement).focus();
  }

  return (
    <div
      ref={root}
      className="aui-guest-composer"
      data-open={open || undefined}
      onClick={(event) => isInput(event.target) && setOpen(true)}
      onFocus={(event) =>
        tabbed.current && isInput(event.target) && setOpen(true)
      }
      onBlur={(event) => {
        if (
          !pressed.current &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
      onKeyDown={onKeyDown}
      onSubmit={() => setOpen(false)}
    >
      <p role="status" className="sr-only">
        {open && "Other questions are above the message."}
      </p>
      {open && (
        <QuestionList
          root={root}
          onPick={(question) => {
            settle(question);
            guest.pick(question);
            setOpen(false);
            // In the press itself, or a phone keeps its keyboard closed.
            inputIn(root.current)?.focus();
          }}
        />
      )}
      {children}
    </div>
  );
}

function QuestionList({
  root,
  onPick,
}: {
  root: RefObject<HTMLDivElement | null>;
  onPick: (question: string) => void;
}) {
  const onboarding = useOnboarding()!;
  const runtime = useOptionalAomiRuntime();
  const shown = useContext(ShownQuestion);
  const written = useComposer((composer) => composer.text.trim());
  const messages = useThread((thread) => thread.messages);
  const [count, setCount] = useState(PAGE);
  const [height, setHeight] = useState<number>();
  const list = useRef<HTMLDivElement>(null);
  const focusAt = useRef<number | undefined>(undefined);
  // Stop and a question's choices are on the page above, so the list takes
  // room of its own there instead of lying over them.
  const inFlow = Boolean(
    runtime?.isRunning ||
    runtime?.pendingActions.some(
      (action) => action.request?.type === "user_input",
    ),
  );

  const questions = useMemo(() => {
    const asked = messages.flatMap((message) =>
      message.role === "user"
        ? message.content.flatMap((part) =>
            part.type === "text" ? [part.text] : [],
          )
        : [],
    );
    return guestQuestions(onboarding.suggestions).filter(
      (question) =>
        question !== shown &&
        question !== written &&
        !asked.some(
          (text) => text === question || text.startsWith(question + "\n"),
        ),
    );
  }, [messages, onboarding.suggestions, shown, written]);
  const stories = hasStories(onboarding);
  const failed = !stories && !onboarding.loading;
  const hasMore = questions.length > count;

  useIsomorphicLayoutEffect(() => {
    const measure = () => {
      const box = list.current?.nextElementSibling;
      const page = root.current?.closest(".aomi-guided-page");
      if (!box || !page) return;
      const end = box.getBoundingClientRect().top - 8;
      const under = (selector: string) =>
        page.querySelector(selector)?.getBoundingClientRect().bottom ?? 0;
      const top = Math.max(
        window.visualViewport?.offsetTop ?? 0,
        page.getBoundingClientRect().top,
        under("header"),
      );
      const room = end - top - 8;
      if (inFlow) return setHeight(Math.max(0, room / 2));
      // The story and its question stay clear, unless a keyboard or a long
      // headline leaves too little under them for a few questions.
      const clear = end - under(".aomi-guided-story") - 24;
      setHeight(Math.max(0, clear < LEAST ? room : Math.min(clear, room)));
    };
    measure();
    const viewport = window.visualViewport;
    window.addEventListener("resize", measure);
    viewport?.addEventListener("resize", measure);
    viewport?.addEventListener("scroll", measure);
    return () => {
      window.removeEventListener("resize", measure);
      viewport?.removeEventListener("resize", measure);
      viewport?.removeEventListener("scroll", measure);
    };
  }, [inFlow, root, shown, stories, failed]);
  // The first added question takes over from "More questions". When a row with
  // focus leaves for another reason, such as a new batch, the message does.
  const focused = useRef<Element>(null);
  useIsomorphicLayoutEffect(() => {
    if (!focused.current || focused.current.isConnected) return;
    focused.current = null;
    if (focusAt.current === undefined) inputIn(root.current)?.focus();
  });
  useEffect(() => {
    if (focusAt.current === undefined) return;
    list.current?.querySelectorAll("button")[focusAt.current]?.focus();
    focusAt.current = undefined;
  }, [count]);

  return (
    <div
      ref={list}
      role="group"
      aria-label="Other questions"
      className="aui-guest-questions"
      data-in-flow={inFlow || undefined}
      style={{ maxHeight: height }}
      // Focus stays in the message.
      onMouseDown={(event) => event.preventDefault()}
      onFocus={(event) => {
        focused.current = event.target;
      }}
      onBlur={() => {
        focused.current = null;
      }}
    >
      <div>
        {!stories && (
          <p role="status">
            <StoriesNote {...onboarding} />
          </p>
        )}
        {questions.slice(0, count).map((question) => (
          <button key={question} type="button" onClick={() => onPick(question)}>
            {question}
          </button>
        ))}
        {hasMore && (
          <button
            type="button"
            className="aui-guest-questions-more"
            onClick={(event) => {
              if (document.activeElement === event.currentTarget)
                focusAt.current = count;
              setCount(count + PAGE);
            }}
          >
            More questions
          </button>
        )}
        {failed && (
          <button
            type="button"
            className="aui-guest-questions-more"
            onClick={onboarding.refresh}
          >
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
