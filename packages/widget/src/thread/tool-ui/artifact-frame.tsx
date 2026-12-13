"use client";

import { cn } from "@/lib/cn";
import type { SyntaxHighlighterProps } from "@assistant-ui/react-markdown";
import { type FC, useMemo, useState } from "react";
import {
  ArrowSquareOutIcon,
  CheckIcon,
  CodeIcon,
  CopyIcon,
  EyeIcon,
  ShieldCheckIcon,
} from "@/icons/ui-icons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { Segmented } from "@/ui/aomi/segmented";
import { TooltipIconButton } from "../tooltip-icon-button";

export type ArtifactKind = "html" | "svg" | "mermaid";

export type ArtifactPayload = {
  kind: ArtifactKind;
  content: string;
  title?: string;
};

const LANGUAGE_TO_KIND: Record<string, ArtifactKind> = {
  html: "html",
  htm: "html",
  svg: "svg",
  mermaid: "mermaid",
  mmd: "mermaid",
};

const KIND_LABELS: Record<ArtifactKind, string> = {
  html: "HTML Preview",
  svg: "SVG Preview",
  mermaid: "Mermaid Diagram",
};

// Strict CSP: zero external fetches, zero cookie/storage/wallet access.
const HTML_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;";
const STATIC_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:;";

export function normalizeArtifactKind(
  language: string | undefined,
): ArtifactKind | null {
  if (!language) return null;
  const key = language.trim().toLowerCase();
  return Object.hasOwn(LANGUAGE_TO_KIND, key) ? LANGUAGE_TO_KIND[key] : null;
}

/**
 * Defense-in-depth sanitization for static SVG artifacts (in addition to
 * `sandbox=""` and strict CSP on the iframe).
 */
export function sanitizeSvgMarkup(raw: string): string {
  return raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "");
}

export function buildArtifactSrcDoc(
  kind: ArtifactKind,
  content: string,
): { srcDoc: string; sandbox: string; fallbackReason?: string } {
  if (kind === "mermaid") {
    return {
      srcDoc: "",
      sandbox: "",
      fallbackReason: "Mermaid diagrams are available as source only",
    };
  }
  if (kind === "svg") {
    const safeSvg = sanitizeSvgMarkup(content);
    const srcDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${STATIC_CSP}"><style>html,body{margin:0;padding:16px;background:Canvas;color:CanvasText;display:flex;align-items:center;justify-content:center;min-height:100%;box-sizing:border-box;}svg{max-width:100%;height:auto;}</style></head><body>${safeSvg}</body></html>`;
    return { srcDoc, sandbox: "" };
  }

  // HTML artifact: sandbox="allow-scripts" ONLY (no allow-same-origin).
  const cspTag = `<meta http-equiv="Content-Security-Policy" content="${HTML_CSP}">`;
  const baseStyle = `<style>*,*::before,*::after{box-sizing:border-box;}body{margin:0;padding:16px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:CanvasText;background:Canvas;line-height:1.5;}</style>`;

  // Install CSP before any model-provided markup, including full documents.
  const srcDoc = `<!DOCTYPE html><meta charset="utf-8">${cspTag}${baseStyle}${content}`;
  return { srcDoc, sandbox: "allow-scripts" };
}

export const SandboxedArtifactCard: FC<ArtifactPayload> = ({
  kind,
  content,
  title,
}) => {
  const [view, setView] = useState<"preview" | "code">("preview");
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState<boolean>();

  const built = useMemo(
    () => buildArtifactSrcDoc(kind, content),
    [kind, content],
  );
  const effectiveView = built.fallbackReason ? "code" : view;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied((ok) => (ok ? undefined : ok)), 2500);
    } catch {
      setCopied(false);
      setView("code");
    }
  };

  const heading = title?.trim() || KIND_LABELS[kind];

  const renderContent = (isModal: boolean) =>
    effectiveView === "preview" ? (
      <iframe
        title={heading}
        srcDoc={built.srcDoc}
        sandbox={built.sandbox}
        referrerPolicy="no-referrer"
        className={cn(
          "aui-artifact-iframe block w-full border-0 bg-white",
          isModal ? "h-[65dvh]" : "h-80",
        )}
      />
    ) : (
      <pre
        className={cn(
          "aui-artifact-code bg-aomi-bg type-meta text-aomi-fg overflow-auto p-3 font-mono leading-relaxed",
          isModal ? "max-h-[72vh]" : "max-h-96",
        )}
      >
        <code>{content}</code>
      </pre>
    );

  return (
    <div
      data-artifact-kind={kind}
      className="aui-artifact-card rounded-card border-aomi-border bg-aomi-surface my-2.5 overflow-hidden border"
    >
      <div className="aui-artifact-header border-aomi-border bg-aomi-raised flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-aomi-fg type-meta truncate font-medium">
            {heading}
          </span>
          <span
            role="status"
            className="border-aomi-border bg-aomi-surface type-label text-aomi-muted inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-medium"
          >
            <ShieldCheckIcon className="size-3" />
            Sandboxed preview
          </span>
        </div>

        <div className="flex items-center gap-1">
          {!built.fallbackReason && (
            <Segmented<"preview" | "code">
              label="Artifact view mode"
              size="sm"
              value={view}
              onChange={setView}
              options={[
                {
                  value: "preview",
                  label: (
                    <>
                      <EyeIcon className="mr-1 size-3.5" />
                      Preview
                    </>
                  ),
                },
                {
                  value: "code",
                  label: (
                    <>
                      <CodeIcon className="mr-1 size-3.5" />
                      Code
                    </>
                  ),
                },
              ]}
            />
          )}

          <TooltipIconButton
            tooltip="Expand preview"
            aria-label="Expand preview"
            onClick={() => setExpanded(true)}
          >
            <ArrowSquareOutIcon className="size-3.5" />
          </TooltipIconButton>

          <TooltipIconButton
            tooltip={copied ? "Copied" : "Copy source"}
            aria-label="Copy source"
            onClick={handleCopy}
          >
            {copied ? (
              <CheckIcon className="size-3.5" />
            ) : (
              <CopyIcon className="size-3.5" />
            )}
          </TooltipIconButton>
        </div>
      </div>

      {copied === false && effectiveView === "code" ? (
        <p role="alert" className="text-aomi-muted type-meta px-3 py-1.5">
          Copy failed. Select the source below and copy it manually.
        </p>
      ) : (
        built.fallbackReason && (
          <div className="border-aomi-border bg-aomi-raised text-aomi-muted type-meta border-b px-3 py-1.5">
            Showing source: {built.fallbackReason}.
          </div>
        )
      )}

      {renderContent(false)}

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="border-aomi-border bg-aomi-surface max-h-[90dvh] max-w-4xl gap-3 overflow-auto p-4 sm:max-w-4xl">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-aomi-fg type-row flex items-center gap-2 font-semibold">
              <span>{heading}</span>
              <span className="border-aomi-border bg-aomi-raised type-label text-aomi-muted inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium">
                <ShieldCheckIcon className="size-3" />
                Sandboxed preview
              </span>
            </DialogTitle>
            <DialogDescription className="text-aomi-muted type-meta">
              Isolated preview with no access to wallets, cookies, or account
              state.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-card border-aomi-border overflow-hidden border">
            {renderContent(true)}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

/**
 * `@assistant-ui/react-markdown` language override that turns fenced
 * `html`, `svg`, and `mermaid` code blocks into artifact cards.
 */
export const ArtifactCodeBlock: FC<SyntaxHighlighterProps> = ({
  language,
  code,
}) => {
  const kind = normalizeArtifactKind(language);
  if (!kind) {
    return (
      <pre className="aui-md-pre rounded-control border-border/50 bg-muted/30 type-meta overflow-x-auto border p-3 leading-relaxed">
        <code>{code}</code>
      </pre>
    );
  }
  return <SandboxedArtifactCard kind={kind} content={code} />;
};
