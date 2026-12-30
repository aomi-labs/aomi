"use client";

import { cn } from "@/lib/cn";
import {
  type CodeHeaderProps,
  MarkdownTextPrimitive,
  unstable_memoizeMarkdownComponents as memoizeMarkdownComponents,
  useIsMarkdownCodeBlock,
} from "@assistant-ui/react-markdown";
import remarkGfm from "remark-gfm";
import {
  type ComponentPropsWithoutRef,
  type FC,
  memo,
  useMemo,
  useState,
} from "react";
import { useMessage } from "@assistant-ui/react";
import { CheckIcon, CopyIcon } from "@/icons/ui-icons";

import { SignInOffer } from "@/frame/onboarding";
import { ReplyPrompts } from "./reply-prompts";
import { remarkReply } from "./reply-markdown";
import type { TraceToolPart } from "@aomi-labs/client/trace";
import { ReplyBlock, ReplyLabel, ReplyScope } from "./reply";
import { TooltipIconButton } from "./tooltip-icon-button";
import { ReplyLink } from "./reference-preview/labels";
import { remarkExplorerLinks, toolExplorerLinks } from "./explorer-links";

// Each renderer owns its selector cache. Text/tool updates with unchanged
// explorer meaning must not recreate the Markdown parser's adapter inputs.
const createExplorerLinkSelector = () => {
  let previous = new Map<string, string | null>();
  return ({ content }: { content: readonly unknown[] }) => {
    const next = toolExplorerLinks(content);
    if (
      next.size !== previous.size ||
      [...next].some(([identifier, url]) => previous.get(identifier) !== url)
    )
      previous = next;
    return previous;
  };
};
const EMPTY_EXPLORER_LINKS = new Map<string, string | null>();

const MarkdownTextImpl = ({
  reply = false,
  foldDetails = false,
  replyTools,
}: {
  reply?: boolean;
  foldDetails?: boolean;
  replyTools?: readonly TraceToolPart[];
  text?: string;
}) => {
  // Detached trace parts can still inherit their message's explorer context.
  const selector = useMemo(createExplorerLinkSelector, []);
  const links =
    useMessage({ optional: true, selector }) ?? EMPTY_EXPLORER_LINKS;
  const running =
    useMessage({
      optional: true,
      selector: (message: { status?: { type: string } }) =>
        message.status?.type === "running",
    }) ?? false;
  const structured = useMessage({
    optional: true,
    selector: (message: { metadata?: { custom?: Record<string, unknown> } }) =>
      Boolean(message.metadata?.custom?.aomiOnboarding),
  });
  const remarkPlugins = useMemo<
    ComponentPropsWithoutRef<typeof MarkdownTextPrimitive>["remarkPlugins"]
  >(
    () =>
      reply
        ? [
            remarkGfm,
            [remarkReply, { running, foldDetails, structured }],
            [remarkExplorerLinks, links],
          ]
        : [
            remarkGfm,
            [remarkReply, { notes: true }],
            [remarkExplorerLinks, links],
          ],
    [links, reply, running, foldDetails, structured],
  );
  const body = (
    <MarkdownDisplay remarkPlugins={remarkPlugins} smooth={!reply} />
  );
  return reply ? <ReplyScope tools={replyTools}>{body}</ReplyScope> : body;
};

const MarkdownDisplay = memo(function MarkdownDisplay({
  remarkPlugins,
  smooth,
}: {
  smooth: boolean;
  remarkPlugins: ComponentPropsWithoutRef<
    typeof MarkdownTextPrimitive
  >["remarkPlugins"];
}) {
  return (
    <MarkdownTextPrimitive
      smooth={smooth}
      remarkPlugins={remarkPlugins}
      // A chart, table or diagram that opens or closes a reply sits as close
      // to its neighbours as a paragraph does.
      className="aui-md [&>:first-child]:mt-0 [&>:last-child]:mb-0"
      components={defaultComponents}
    />
  );
});

export const MarkdownText = memo(MarkdownTextImpl);

const CodeHeader: FC<CodeHeaderProps> = ({ language, code }) => {
  const { isCopied, copyToClipboard } = useCopyToClipboard();
  const onCopy = () => {
    if (!code || isCopied) return;
    copyToClipboard(code);
  };

  return (
    <div className="aui-code-header-root border-border/50 bg-muted/50 type-meta mt-2.5 flex items-center justify-between rounded-t-lg border border-b-0 px-3 py-1.5">
      <span className="aui-code-header-language text-muted-foreground font-medium lowercase">
        {language}
      </span>
      <TooltipIconButton tooltip="Copy" onClick={onCopy}>
        {!isCopied && <CopyIcon />}
        {isCopied && <CheckIcon />}
      </TooltipIconButton>
    </div>
  );
};

const useCopyToClipboard = ({
  copiedDuration = 3000,
}: {
  copiedDuration?: number;
} = {}) => {
  const [isCopied, setIsCopied] = useState<boolean>(false);

  const copyToClipboard = (value: string) => {
    if (!value) return;

    navigator.clipboard.writeText(value).then(() => {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), copiedDuration);
    });
  };

  return { isCopied, copyToClipboard };
};

const defaultComponents = memoizeMarkdownComponents({
  span: ({ children, ...props }) => {
    const id = (props as Record<string, unknown>)["data-reply-id"];
    return typeof id === "string" ? (
      <ReplyLabel id={id} />
    ) : (
      <span {...props}>{children}</span>
    );
  },
  div: ({ children, ...props }) => {
    if ((props as Record<string, unknown>)["data-guided-details"] !== undefined)
      return (
        <details className="aui-guided-details">
          <summary>View details and sources</summary>
          {children}
        </details>
      );
    const offer = (props as Record<string, string | undefined>)[
      "data-offer-sign-in"
    ];
    if (offer !== undefined) {
      const { "data-offer-others": others } = props as Record<
        string,
        string | undefined
      >;
      return <SignInOffer others={others} />;
    }
    const prompts = (props as Record<string, unknown>)["data-reply-prompts"];
    if (typeof prompts === "string") return <ReplyPrompts source={prompts} />;
    const pending = (props as Record<string, unknown>)["data-reply-pending"];
    if (pending)
      return (
        <div
          role="status"
          className="text-aomi-muted type-meta my-3 flex items-center gap-2"
        >
          <span
            aria-hidden="true"
            className="text-aomi-accent flex h-3 items-end gap-0.5 motion-safe:animate-pulse"
          >
            {[6, 12, 9].map((height) => (
              <span
                key={height}
                className="w-0.5 rounded-full bg-current"
                style={{ height }}
              />
            ))}
          </span>
          {pending === "chart" ? "Drawing chart…" : "Drawing diagram…"}
        </div>
      );
    const language = (props as Record<string, unknown>)["data-reply-block"];
    const body = (props as Record<string, unknown>)["data-reply-body"];
    return typeof language === "string" && typeof body === "string" ? (
      <ReplyBlock language={language} body={body} />
    ) : (
      <div {...props}>{children}</div>
    );
  },
  h1: ({ className, ...props }) => (
    <h1
      className={cn(
        "aui-md-h1 type-section mb-2 scroll-m-20 first:mt-0 last:mb-0",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"h1">)}
    />
  ),
  h2: ({ className, ...props }) => (
    <h2
      className={cn(
        "aui-md-h2 type-row mb-1.5 mt-3 scroll-m-20 font-semibold first:mt-0 last:mb-0",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"h2">)}
    />
  ),
  h3: ({ className, ...props }) => (
    <h3
      className={cn(
        "aui-md-h3 type-row mb-1 mt-2.5 scroll-m-20 font-semibold first:mt-0 last:mb-0",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"h3">)}
    />
  ),
  h4: ({ className, ...props }) => (
    <h4
      className={cn(
        "aui-md-h4 type-row mb-1 mt-2 scroll-m-20 font-normal first:mt-0 last:mb-0",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"h4">)}
    />
  ),
  h5: ({ className, ...props }) => (
    <h5
      className={cn(
        "aui-md-h5 type-row mb-1 mt-2 font-normal first:mt-0 last:mb-0",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"h5">)}
    />
  ),
  h6: ({ className, ...props }) => (
    <h6
      className={cn(
        "aui-md-h6 type-row mb-1 mt-2 font-normal first:mt-0 last:mb-0",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"h6">)}
    />
  ),
  p: ({ className, ...props }) => (
    <p
      className={cn(
        "aui-md-p my-2.5 leading-normal first:mt-0 last:mb-0",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"p">)}
    />
  ),
  a: ({ className, ...props }) => (
    <ReplyLink
      className={className}
      {...(props as ComponentPropsWithoutRef<"a">)}
    />
  ),
  blockquote: ({ className, ...props }) => (
    <blockquote
      className={cn(
        "aui-md-blockquote border-muted-foreground/30 text-muted-foreground my-2.5 border-l-2 pl-3 italic",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"blockquote">)}
    />
  ),
  ul: ({ className, ...props }) => (
    <ul
      className={cn(
        "aui-md-ul marker:text-muted-foreground my-2 ml-4 list-disc [&>li]:mt-1",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"ul">)}
    />
  ),
  ol: ({ className, ...props }) => (
    <ol
      className={cn(
        "aui-md-ol marker:text-muted-foreground my-2 ml-4 list-decimal [&>li]:mt-1",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"ol">)}
    />
  ),
  hr: ({ className, ...props }) => (
    <hr
      className={cn("aui-md-hr border-muted-foreground/20 my-2", className)}
      {...(props as ComponentPropsWithoutRef<"hr">)}
    />
  ),
  table: ({ className, ...props }) => (
    <div className="my-3 max-w-full overflow-x-auto">
      <table
        className={cn(
          "aui-md-table w-full border-separate border-spacing-0 tabular-nums",
          className,
        )}
        {...(props as ComponentPropsWithoutRef<"table">)}
      />
    </div>
  ),
  th: ({ className, ...props }) => (
    <th
      className={cn(
        "aui-md-th text-aomi-muted border-aomi-border type-meta border-b px-3 py-2 text-left font-medium first:pl-0 last:pr-0 [&[align=center]]:text-center [&[align=right]]:text-right",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"th">)}
    />
  ),
  td: ({ className, ...props }) => (
    <td
      className={cn(
        "aui-md-td border-aomi-border border-b px-3 py-2 text-left first:pl-0 last:pr-0 [&[align=center]]:text-center [&[align=right]]:text-right",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"td">)}
    />
  ),
  tr: ({ className, ...props }) => (
    <tr
      className={cn("aui-md-tr m-0 border-b p-0 first:border-t", className)}
      {...(props as ComponentPropsWithoutRef<"tr">)}
    />
  ),
  li: ({ className, ...props }) => (
    <li
      className={cn("aui-md-li leading-normal", className)}
      {...(props as ComponentPropsWithoutRef<"li">)}
    />
  ),
  sup: ({ className, ...props }) => (
    <sup
      className={cn("aui-md-sup [&>a]:type-meta [&>a]:no-underline", className)}
      {...(props as ComponentPropsWithoutRef<"sup">)}
    />
  ),
  pre: ({ className, ...props }) => (
    <pre
      className={cn(
        "aui-md-pre border-border/50 bg-muted/30 type-meta overflow-x-auto rounded-b-lg rounded-t-none border border-t-0 p-3 leading-relaxed",
        className,
      )}
      {...(props as ComponentPropsWithoutRef<"pre">)}
    />
  ),
  code: function Code({ className, ...props }) {
    const isCodeBlock = useIsMarkdownCodeBlock();
    return (
      <code
        className={cn(
          !isCodeBlock &&
            "aui-md-inline-code border-border/50 bg-muted/50 rounded-control border px-1.5 py-0.5 font-mono text-[0.85em] [overflow-wrap:anywhere]",
          className,
        )}
        {...(props as ComponentPropsWithoutRef<"code">)}
      />
    );
  },
  CodeHeader,
});
