import {
  AomiButton,
  Notice,
  useConfirmDialog,
} from "@aomi-labs/widget/controls";
import { ArchiveIcon } from "@aomi-labs/widget/icons";

import { HttpRequestError } from "@/lib/request-retry";

import type { ReleaseKind } from "./client";
import { useArchive } from "./hooks";

const WHAT = {
  agent:
    "No one can chat with it, and its channels stop answering. Its name, releases and history stay, and you can restore it here.",
  package:
    "It leaves the Library and stops working in chats that added it. Its name, releases and history stay, and you can restore it here.",
} satisfies Record<ReleaseKind, string>;

/** A refusal says why in a sentence of its own; its code is for tools. */
const said = (error: Error) =>
  (error instanceof HttpRequestError &&
    (error.body as { message?: string } | null)?.message) ||
  error.message;

/** The way to retire an agent or package without losing it. */
export function ArchiveButton({
  kind,
  name,
  title,
}: {
  kind: ReleaseKind;
  name: string;
  title: string;
}) {
  const archive = useArchive(kind, name);
  const { confirm, dialog } = useConfirmDialog();
  return (
    <div className="flex flex-col items-start gap-2">
      <AomiButton
        size="sm"
        variant="ghost"
        busy={archive.isPending}
        onClick={async () => {
          if (
            await confirm({
              title: `Archive ${title}?`,
              description: WHAT[kind],
              confirmLabel: "Archive",
              tone: "danger",
            })
          )
            archive.mutate(true);
        }}
      >
        <ArchiveIcon />
        Archive {kind}
      </AomiButton>
      {archive.error ? <Notice>{said(archive.error)}</Notice> : null}
      {dialog}
    </div>
  );
}

/** Said at the top of an archived page, with the way back. */
export function ArchivedNotice({
  kind,
  name,
}: {
  kind: ReleaseKind;
  name: string;
}) {
  const archive = useArchive(kind, name);
  return (
    <Notice
      tone="neutral"
      action={
        <AomiButton
          size="sm"
          busy={archive.isPending}
          onClick={() => archive.mutate(false)}
        >
          Restore
        </AomiButton>
      }
    >
      {archive.error
        ? said(archive.error)
        : kind === "agent"
          ? "Archived. No one can chat with this agent."
          : "Archived. No one can use this package."}
    </Notice>
  );
}
