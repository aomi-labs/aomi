"use client";

import { lazy, Suspense } from "react";
import type { CommitSignPanelProps } from "./commit-sign-panel";

export type { CommitSignPanelProps } from "./commit-sign-panel";

// Only the portal's /sign/:ref page renders it, so it loads on demand, off
// the host-composition bundle.
const loadPanel = () => import("./commit-sign-panel");
const Panel = lazy(() =>
  loadPanel().then((module) => ({ default: module.CommitSignPanel })),
);

/**
 * Start loading the sign page's sheet, Approve step included, while the
 * commit is still being fetched, so the review renders when it arrives.
 */
export function preloadCommitSignPanel(): void {
  void loadPanel();
  void import("./approval");
}

/** The `/sign/:ref` page's sheet: the review, then a tick, an expiry or a refusal. */
export function CommitSignPanel(props: CommitSignPanelProps) {
  return (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  );
}
