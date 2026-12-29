"use client";
import { unstable_useComposerInput } from "@assistant-ui/react";
import type { CapabilityHint } from "@aomi-labs/client";
import { useAomiDisplayCache } from "@aomi-labs/react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FC,
  type KeyboardEvent,
  type ClipboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { assetTags, takeTag } from "./asset-tags";
import { pastedParts } from "./clipboard";
import { useCapabilityComposer } from "./provider";
import { useCapabilityCatalog } from "./catalog";
import { CapabilityPicker } from "./picker";
import { cn } from "@/lib/cn";
import { testIds } from "@/test-ids";
import { MENTION_NOUN, pickerGroups, type PickerItem } from "./model";
import {
  clearEmptyEditorStructure,
  detectAnchoredTrigger,
  detectTrigger,
  mentionKeysFromEditor,
  removeCapabilityMentionBeforeCaret,
  textFromEditor,
  type ButtonTriggerRange,
  type TriggerChar,
  type TriggerRange,
} from "./editor-dom";
import { tokenSearchChain, usePrepareTokens, useTokenSearch } from "./tokens";
import { usePreloadMarks } from "@/icons/package-mark";
import { splitCapabilityText } from "@/thread/capability-message-text";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import { dollarPickerGroups } from "./positions";

const EMPTY = { __html: "" };

const MENTION_GLYPH: Record<PickerItem["kind"], string> = {
  package: "▣",
  agent: "▦",
  chain: "◇",
  wallet: "◈",
  token: "$",
  position: "◆",
};

/** The mention's text in the sent message, e.g. "◈ Main", or "$USDC". */
const mentionToken = (item: PickerItem) =>
  item.kind === "token"
    ? `$${item.label}`
    : `${MENTION_GLYPH[item.kind]} ${item.label}`;

type IconPortal = {
  target: HTMLSpanElement;
  Icon: PickerItem["Icon"];
  className?: string;
};

/** A tag node, plus the slots its icons render into through portals: its
 * mark, and a token's chain after its `$SYMBOL`. */
function createMention(item: PickerItem) {
  const mention = document.createElement("span");
  mention.contentEditable = "false";
  mention.dataset.capabilityKey = item.key;
  mention.dataset.capabilityKind = item.kind;
  // Plain inline text on the line's baseline, like the sent message.
  mention.className =
    "text-aomi-accent-strong mx-0.5 whitespace-nowrap font-medium";
  mention.dataset.capabilityToken = mentionToken(item);
  const iconTarget = document.createElement("span");
  iconTarget.setAttribute("aria-hidden", "true");
  iconTarget.className =
    "mr-1 inline-flex size-3.5 items-center justify-center align-[-0.175em]";
  const label = document.createElement("span");
  label.textContent = item.label;
  mention.append(iconTarget, label);
  const portals: IconPortal[] = [{ target: iconTarget, Icon: item.Icon }];
  if (item.ChainMark) {
    const chainTarget = document.createElement("span");
    chainTarget.setAttribute("aria-hidden", "true");
    chainTarget.className =
      "text-aomi-muted ml-1 inline-flex size-3 items-center justify-center align-[-0.1em]";
    mention.append(chainTarget);
    portals.push({
      target: chainTarget,
      Icon: item.ChainMark,
      className: "size-3",
    });
  }
  const labelText = `${MENTION_NOUN[item.kind]} ${item.label}`;
  mention.setAttribute("aria-label", labelText);
  return { mention, portals };
}

export const CapabilityMentionInput: FC<{
  placeholder: string;
  className: string;
  ariaLabel?: string;
  testId?: string;
  autoFocus?: boolean;
  originalHints?: readonly CapabilityHint[];
  reply?: {
    value: string;
    setText: (text: string) => void;
    isDisabled: boolean;
  };
}> = ({
  placeholder,
  className,
  ariaLabel = "Message input",
  testId = testIds.composerInput,
  autoFocus,
  originalHints,
  reply,
}) => {
  const insertingHostTag = useRef(false);
  const cache = useAomiDisplayCache();
  const aomi = cache?.aomi;
  const frame = cache?.client;
  const owner = cache?.scope.account?.id;
  const picked = useMemo(() => new Map<string, PickerItem>(), [frame, owner]);
  const prepareGuestSession = useCallback(() => {
    if (insertingHostTag.current) return;
    void aomi?.raw.prepareGuestSession().catch(() => {
      // Send joins the same operation and owns the actionable error surface.
    });
  }, [aomi]);
  const editorRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const pickerId = useId();
  const triggerRef = useRef<TriggerRange | null>(null);
  const buttonTriggerRef = useRef<ButtonTriggerRange | null>(null);
  const pickerSourceRef = useRef<"mention" | "button" | null>(null);
  const lastTextRef = useRef("");
  const [query, setQuery] = useState<string | null>(null);
  const [trigger, setTrigger] = useState<TriggerChar>("@");
  const [highlighted, setHighlighted] = useState(-1);
  const [hasText, setHasText] = useState(false);
  // False while the page is still the server's HTML.
  const [live, setLive] = useState(false);
  const [mentionIconPortals, setMentionIconPortals] = useState<IconPortal[]>(
    [],
  );
  const composer = unstable_useComposerInput();
  const { value, setText, isDisabled } = reply ?? composer;
  const {
    mentions,
    addMention,
    retainMentions,
    hintsEnabled,
    capabilityPickerRequest,
    consumeCapabilityPickerRequest,
    tagRequest,
    consumeTagRequest,
    allowAgentMentions,
  } = useCapabilityComposer();
  const items = useCapabilityCatalog();
  // "$" searches the server, on the chain an "@chain" tag names.
  const tokenChain = tokenSearchChain(mentions);
  const tokens = useTokenSearch(
    hintsEnabled && trigger === "$" ? query : null,
    tokenChain,
  );
  // "$" leads with the person's own positions and tokens.
  const portfolio = useOptionalPortfolio();
  const picking = hintsEnabled && trigger === "$" && query !== null;
  const loadPortfolio = portfolio?.load;
  useEffect(() => {
    if (picking) loadPortfolio?.();
  }, [loadPortfolio, picking]);

  // Marks load when tagging is near, never with the page.
  const prepareTokens = usePrepareTokens();
  const preloadMarks = usePreloadMarks();
  const tagging = hintsEnabled && trigger === "@" && query !== null;
  useEffect(() => {
    if (tagging) preloadMarks(items.map(({ iconUrl }) => iconUrl));
  }, [items, preloadMarks, tagging]);

  useEffect(() => () => retainMentions([]), [retainMentions]);

  const visibleGroups = useMemo(() => {
    if (!hintsEnabled || query === null) return [];
    if (trigger === "$")
      return dollarPickerGroups({
        query,
        positions: portfolio?.positions ?? [],
        tokens: portfolio?.tokens ?? [],
        registry: tokens.items,
        names: portfolio?.packageNames,
      });
    return pickerGroups(items, query);
  }, [hintsEnabled, items, portfolio, query, tokens.items, trigger]);

  const visibleItems = useMemo(
    () => visibleGroups.flatMap((group) => group.items),
    [visibleGroups],
  );

  useEffect(() => {
    setHighlighted(query !== null && visibleItems.length > 0 ? 0 : -1);
  }, [query, visibleItems.length]);

  const closePicker = useCallback(() => {
    buttonTriggerRef.current?.marker.remove();
    buttonTriggerRef.current = null;
    pickerSourceRef.current = null;
    triggerRef.current = null;
    setQuery(null);
  }, []);

  useEffect(() => {
    if (query === null) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (
        editorRef.current?.contains(target) ||
        pickerRef.current?.contains(target)
      ) {
        return;
      }
      closePicker();
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown, true);
    return () =>
      document.removeEventListener(
        "pointerdown",
        handleOutsidePointerDown,
        true,
      );
  }, [closePicker, query]);

  const syncPicker = useCallback(() => {
    if (!hintsEnabled) {
      closePicker();
      return;
    }
    const editor = editorRef.current;
    if (!editor) return;
    if (pickerSourceRef.current === "button") {
      const trigger = detectAnchoredTrigger(buttonTriggerRef.current, editor);
      if (!trigger) {
        closePicker();
        return;
      }
      buttonTriggerRef.current = trigger.range;
      setTrigger("@");
      setQuery(trigger.query);
      return;
    }

    const trigger = detectTrigger();
    if (!trigger) {
      closePicker();
      return;
    }
    pickerSourceRef.current = "mention";
    triggerRef.current = trigger.range;
    setTrigger(trigger.trigger);
    setQuery(trigger.query);
  }, [closePicker, hintsEnabled]);

  const syncEditor = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const text = textFromEditor(editor);
    const normalizedText = text.trim().length === 0 ? "" : text;
    if (!normalizedText && editor.textContent) editor.textContent = "";
    lastTextRef.current = normalizedText;
    setHasText(normalizedText.length > 0);
    setText(normalizedText);
    retainMentions(mentionKeysFromEditor(editor));
    setMentionIconPortals((current) =>
      current.filter(({ target }) => target.isConnected),
    );
    syncPicker();
  }, [retainMentions, setText, syncPicker]);

  useEffect(() => {
    if (highlighted < 0) return;
    const picker = pickerRef.current;
    const option = picker?.querySelector<HTMLElement>(
      `[data-capability-index="${highlighted}"]`,
    );
    if (!picker || !option) return;

    const pickerBounds = picker.getBoundingClientRect();
    const optionBounds = option.getBoundingClientRect();
    if (optionBounds.top < pickerBounds.top) {
      picker.scrollTop -= pickerBounds.top - optionBounds.top;
    } else if (optionBounds.bottom > pickerBounds.bottom) {
      picker.scrollTop += optionBounds.bottom - pickerBounds.bottom;
    }
  }, [highlighted]);

  useEffect(() => {
    if (hintsEnabled) return;
    const editor = editorRef.current;
    if (!editor) return;
    setMentionIconPortals([]);
    closePicker();
    // Resync only after removing tags. A freshly mounted editor is still empty
    // while the composer may hold a restored draft, and syncing would erase it.
    const tags = editor.querySelectorAll<HTMLElement>("[data-capability-key]");
    if (tags.length === 0) return;
    tags.forEach((node) => node.remove());
    syncEditor();
  }, [closePicker, hintsEnabled, syncEditor]);

  // Text set from outside (an edit's original message, a restored send)
  // shows its tags as tags again.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (!live) {
      setLive(true);
      // Keep what someone typed before the page came alive.
      if (!value && editor.textContent) return syncEditor();
    }
    if (value === lastTextRef.current) return;
    const byToken = assetTags(
      hintsEnabled && originalHints ? originalHints : [],
    );
    if (hintsEnabled) {
      for (const item of items) {
        const token = mentionToken(item);
        if (
          !byToken.has(token) ||
          originalHints?.some(
            (hint) => hint.kind === item.kind && hint.id === item.id,
          )
        ) {
          byToken.set(token, [item]);
        }
      }
      if (!originalHints) {
        for (const item of picked.values())
          byToken.set(mentionToken(item), [item]);
      }
    }
    const portals: IconPortal[] = [];
    editor.replaceChildren(
      ...splitCapabilityText(
        value,
        [...byToken].map(([token, matches]) => ({ ...matches[0], token })),
      ).map((segment) => {
        if (segment.type === "text")
          return document.createTextNode(segment.text);
        const item = takeTag(byToken, segment.capability.token);
        if (!item) return document.createTextNode(segment.capability.token);
        const created = createMention(item);
        portals.push(...created.portals);
        addMention(item);
        return created.mention;
      }),
    );
    setMentionIconPortals(portals);
    lastTextRef.current = value;
    setHasText(value.trim().length > 0);
    closePicker();
    retainMentions(mentionKeysFromEditor(editor));
    if (autoFocus && document.activeElement !== editor) {
      editor.focus();
      window.getSelection()?.selectAllChildren(editor);
      window.getSelection()?.collapseToEnd();
    }
  }, [
    addMention,
    autoFocus,
    closePicker,
    hintsEnabled,
    items,
    live,
    originalHints,
    picked,
    retainMentions,
    syncEditor,
    value,
  ]);

  // An empty input has no text to restore above, so it takes the cursor here.
  // Not on touch, where it would open the keyboard, nor from another field.
  useEffect(() => {
    if (
      autoFocus &&
      !window.matchMedia?.("(pointer: coarse)").matches &&
      !document.activeElement?.matches(
        "input, textarea, select, [contenteditable=true]",
      )
    )
      editorRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    if (capabilityPickerRequest === 0 || !hintsEnabled || isDisabled) return;
    const editor = editorRef.current;
    if (!editor) return;

    closePicker();
    clearEmptyEditorStructure(editor);
    const selection = window.getSelection();
    const selectionNode = selection?.anchorNode;
    const selectionInsideMention =
      selectionNode instanceof Text &&
      selectionNode.parentElement?.closest("[data-capability-key]");
    let node: Text;
    let offset: number;
    if (
      selection?.isCollapsed &&
      selectionNode instanceof Text &&
      editor.contains(selectionNode) &&
      !selectionInsideMention
    ) {
      node = selectionNode;
      offset = selection.anchorOffset;
    } else if (editor.lastChild instanceof Text) {
      node = editor.lastChild;
      offset = node.data.length;
    } else {
      node = document.createTextNode("");
      editor.append(node);
      offset = 0;
    }

    const marker = document.createElement("span");
    marker.contentEditable = "false";
    marker.dataset.capabilityPickerAnchor = "";
    marker.setAttribute("aria-hidden", "true");
    marker.className =
      "pointer-events-none inline-block h-0 w-0 overflow-hidden align-baseline";
    marker.textContent = "\u200b";
    const range = document.createRange();
    range.setStart(node, offset);
    range.collapse(true);
    range.insertNode(marker);
    const inputNode = document.createTextNode("");
    marker.after(inputNode);
    range.setStart(inputNode, 0);
    range.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(range);
    editor.focus();

    pickerSourceRef.current = "button";
    buttonTriggerRef.current = { marker, endNode: inputNode, end: 0 };
    setTrigger("@");
    setQuery("");
    setHighlighted(0);
    consumeCapabilityPickerRequest();
  }, [
    capabilityPickerRequest,
    closePicker,
    consumeCapabilityPickerRequest,
    hintsEnabled,
    isDisabled,
  ]);

  const insertItemAtRange = useCallback(
    (item: PickerItem, range: Range) => {
      if (item.disabled) return;
      const editor = editorRef.current;
      if (!editor) return;
      range.deleteContents();
      const { mention, portals } = createMention(item);
      range.insertNode(mention);
      setMentionIconPortals((current) => [...current, ...portals]);
      if (item.kind === "token" || item.kind === "position") {
        picked.set(item.key, item);
      }
      const following = mention.nextSibling;
      if (following instanceof Text && following.data.startsWith(" ")) {
        following.deleteData(0, 1);
      }
      const space = document.createTextNode(" ");
      mention.after(space);

      const selection = window.getSelection();
      range.setStartAfter(space);
      range.collapse(true);
      selection?.removeAllRanges();
      selection?.addRange(range);

      addMention(item);
      closePicker();
      syncEditor();
      editor.focus();
    },
    [addMention, closePicker, picked, syncEditor],
  );

  const selectItem = useCallback(
    (item: PickerItem) => {
      if (item.disabled) return;
      const range = document.createRange();
      if (pickerSourceRef.current === "button") {
        const trigger = buttonTriggerRef.current;
        if (!trigger?.marker.isConnected || !trigger.endNode.isConnected)
          return;
        range.setStartBefore(trigger.marker);
        range.setEnd(trigger.endNode, trigger.end);
      } else {
        const trigger = triggerRef.current;
        if (!trigger?.node.isConnected) return;
        range.setStart(trigger.node, trigger.start);
        range.setEnd(trigger.node, trigger.end);
      }
      insertItemAtRange(item, range);
    },
    [insertItemAtRange],
  );

  // A host agent tag (e.g. an "Open in chat" link) or the Library's "Use in
  // chat" lands as a regular mention once the catalog knows it, as if picked
  // from the + menu, after what is already written.
  useEffect(() => {
    const editor = editorRef.current;
    if (!tagRequest || isDisabled || !editor) return;
    if (!hintsEnabled) {
      // Direct has no tags: the package is on there, so just start writing.
      if (tagRequest.kind === "agent") return;
      consumeTagRequest();
      editor.focus();
      return;
    }
    const item =
      tagRequest.tags?.[0] ??
      [...items, ...picked.values()].find(
        (candidate) =>
          candidate.kind === tagRequest.kind &&
          (candidate.agentName ?? candidate.id) === tagRequest.id,
      );
    if (!item) return;
    consumeTagRequest();
    // The focus here is not the person's own.
    insertingHostTag.current = true;
    try {
      if (tagRequest.replace) {
        editor.replaceChildren();
        syncEditor();
      }
      closePicker();
      clearEmptyEditorStructure(editor);
      if (/\S$/.test(editor.textContent ?? "")) editor.append(" ");
      // A position button writes its request before the tag.
      if (tagRequest.text) editor.append(`${tagRequest.text} `);
      for (const tag of tagRequest.tags ?? [item]) {
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        insertItemAtRange(tag, range);
      }
    } finally {
      insertingHostTag.current = false;
    }
  }, [
    closePicker,
    consumeTagRequest,
    hintsEnabled,
    insertItemAtRange,
    isDisabled,
    items,
    picked,
    syncEditor,
    tagRequest,
  ]);

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    if (isDisabled) return;
    const { clipboardData: data, currentTarget: editor } = event;
    if (!data.types.includes("text/plain") && !data.types.includes("text/html"))
      return;
    event.preventDefault();
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (!selection || !range || !editor.contains(range.commonAncestorContainer))
      return;
    const parts = pastedParts(
      data,
      items,
      hintsEnabled ? cache?.scope : undefined,
    );
    if (!parts.some(Boolean)) return;
    prepareGuestSession();
    closePicker();
    // Keep native undo and line breaks for ordinary text, never clipboard HTML.
    if (
      parts.length === 1 &&
      typeof parts[0] === "string" &&
      document.execCommand?.("insertText", false, parts[0])
    )
      return;

    const fragment = document.createDocumentFragment();
    const portals: IconPortal[] = [];
    for (const part of parts) {
      if (typeof part === "string") {
        if (part) fragment.append(part);
        continue;
      }
      const created = createMention(part);
      fragment.append(created.mention);
      portals.push(...created.portals);
      addMention(part);
    }
    const last = fragment.lastChild!;
    range.deleteContents();
    range.insertNode(fragment);
    range.setStartAfter(last);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    setMentionIconPortals((current) => [...current, ...portals]);
    syncEditor();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (
      event.key === "Backspace" &&
      editorRef.current &&
      removeCapabilityMentionBeforeCaret(editorRef.current)
    ) {
      event.preventDefault();
      closePicker();
      syncEditor();
      return;
    }
    if (query !== null && visibleItems.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setHighlighted((value) =>
          value < 0 ? 0 : (value + 1) % visibleItems.length,
        );
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setHighlighted((value) =>
          value < 0
            ? visibleItems.length - 1
            : (value - 1 + visibleItems.length) % visibleItems.length,
        );
        return;
      }
      if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
        event.preventDefault();
        selectItem(visibleItems[highlighted] ?? visibleItems[0]!);
        return;
      }
    }
    if (event.key === "Escape" && query !== null) {
      event.preventDefault();
      closePicker();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      editorRef.current?.closest("form")?.requestSubmit();
    }
  };

  return (
    <>
      <div className="relative">
        <div className={`${className} flex flex-wrap items-baseline gap-x-1`}>
          <div className="relative grid min-w-0 flex-1">
            {!hasText ? (
              <span
                className={cn(
                  "text-aomi-muted pointer-events-none col-start-1 row-start-1 min-w-0 [overflow-wrap:anywhere]",
                  !live && "[&:has(+:not(:empty))]:invisible",
                )}
              >
                {placeholder}
              </span>
            ) : null}
            <div
              ref={editorRef}
              role="textbox"
              aria-label={ariaLabel}
              data-testid={testId}
              aria-multiline="true"
              aria-autocomplete="list"
              aria-expanded={query !== null}
              aria-controls={query !== null ? pickerId : undefined}
              aria-activedescendant={
                query !== null && highlighted >= 0
                  ? `${pickerId}-option-${highlighted}`
                  : undefined
              }
              contentEditable={!isDisabled}
              suppressContentEditableWarning
              // Never React's to fill, so text typed early is no mismatch.
              suppressHydrationWarning
              dangerouslySetInnerHTML={EMPTY}
              onFocus={() => {
                prepareGuestSession();
                if (hintsEnabled) prepareTokens();
              }}
              onPointerDown={prepareGuestSession}
              onInput={() => {
                prepareGuestSession();
                syncEditor();
              }}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              className="col-start-1 row-start-1 min-h-[30px] w-full min-w-0 outline-none [overflow-wrap:anywhere]"
            />
          </div>
        </div>
        {hintsEnabled && query !== null ? (
          <CapabilityPicker
            pickerId={pickerId}
            pickerRef={pickerRef}
            visibleGroups={visibleGroups}
            highlighted={highlighted}
            onHighlight={setHighlighted}
            onSelect={selectItem}
            agents={allowAgentMentions}
            trigger={trigger}
            tokenStatus={tokens.status}
            positions={Boolean(portfolio)}
          />
        ) : null}
      </div>
      {mentionIconPortals.map(({ target, Icon, className }) =>
        createPortal(<Icon className={className ?? "size-3.5"} />, target),
      )}
    </>
  );
};
