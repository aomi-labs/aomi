import { cn } from "@aomi-labs/widget";
import {
  CaretDownIcon,
  CaretRightIcon,
  FileIcon,
  FolderIcon,
} from "@aomi-labs/widget/icons";
import { useState } from "react";

import type { BuildFileNode } from "@/features/build/contracts";

function FileTreeNode({
  node,
  depth = 0,
  onFileSelect,
}: {
  node: BuildFileNode;
  depth?: number;
  onFileSelect?: (path: string) => void;
}) {
  const isFolder = node.type === "folder";
  const [open, setOpen] = useState(depth < 2);
  const name = node.path.split("/").pop() ?? node.path;
  const clickable = isFolder || onFileSelect !== undefined;

  return (
    <div>
      <button
        type="button"
        disabled={!clickable}
        onClick={() =>
          isFolder ? setOpen((v) => !v) : onFileSelect?.(node.path)
        }
        className={cn(
          "flex w-full items-center rounded-chip gap-1.5 px-1.5 py-1 text-left type-meta transition-colors",
          clickable ? "hover:bg-aomi-hover cursor-pointer" : "cursor-default",
        )}
        style={{ paddingLeft: depth * 12 + 6 }}
        title={node.path}
      >
        {isFolder ? (
          open ? (
            <CaretDownIcon className="text-aomi-muted size-3 shrink-0" />
          ) : (
            <CaretRightIcon className="text-aomi-muted size-3 shrink-0" />
          )
        ) : (
          <span className="inline-block w-3 shrink-0" />
        )}
        {isFolder ? (
          <FolderIcon className="text-aomi-warning size-3.5 shrink-0" />
        ) : (
          <FileIcon className="text-aomi-accent-strong size-3.5 shrink-0" />
        )}
        <span
          className={cn(
            "truncate",
            isFolder ? "text-aomi-fg" : "text-aomi-muted",
          )}
        >
          {name}
        </span>
      </button>
      {isFolder && open
        ? node.children?.map((child) => (
            <FileTreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              onFileSelect={onFileSelect}
            />
          ))
        : null}
    </div>
  );
}

type FileTreePreviewProps = {
  tree: BuildFileNode[];
  className?: string;
  /** When set, files become clickable (source viewer). */
  onFileSelect?: (path: string) => void;
};

export function FileTreePreview({
  tree,
  className,
  onFileSelect,
}: FileTreePreviewProps) {
  if (!tree.length) {
    return (
      <div className={cn("panel-inset p-4 text-center", className)}>
        <p className="text-aomi-muted type-meta">
          Files appear when generate runs.
        </p>
      </div>
    );
  }

  return (
    <div className={cn("panel-inset overflow-hidden p-2", className)}>
      <p className="text-aomi-muted mb-2 px-1.5 type-eyebrow">
        Generated files
      </p>
      {tree.map((node) => (
        <FileTreeNode key={node.path} node={node} onFileSelect={onFileSelect} />
      ))}
    </div>
  );
}
