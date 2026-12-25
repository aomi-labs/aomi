import {
  AomiButton,
  CopyButton,
  StatusPill,
} from "@aomi-labs/widget/controls";
import { Cell } from "@/features/packages/ui";

/** A key or code right after it was made: the only time it can be read. */
export function OneTime({
  what,
  note,
  value,
  onDone,
}: {
  /** "key" or "code". */
  what: string;
  note?: string;
  value: string;
  onDone: () => void;
}) {
  return (
    <div className="flex flex-col gap-2.5 px-4 py-4">
      <div>
        <p className="type-row">Copy this {what} now. It is not shown again.</p>
        {note ? <p className="type-meta text-aomi-muted">{note}</p> : null}
      </div>
      <div className="flex items-center gap-2">
        <code className="type-address bg-aomi-surface-2 rounded-control min-w-0 flex-1 px-3 py-2.5 break-all select-all">
          {value}
        </code>
        <CopyButton value={value} label={`Copy ${what}`} />
        <AomiButton size="sm" onClick={onDone}>
          Done
        </AomiButton>
      </div>
    </div>
  );
}

/** The last two columns of both tables. A narrow page keeps only the last
 * cell, so a revoked row says so there too. */
export function StatusAndRevoke({
  revoked,
  busy,
  onRevoke,
}: {
  revoked: boolean;
  busy: boolean;
  onRevoke: () => void;
}) {
  return (
    <>
      <Cell width={90}>
        {revoked ? (
          <StatusPill>Revoked</StatusPill>
        ) : (
          <StatusPill tone="success" dot>
            Active
          </StatusPill>
        )}
      </Cell>
      <Cell width={74} end>
        {revoked ? (
          <span className="@3xl:hidden">
            <StatusPill>Revoked</StatusPill>
          </span>
        ) : (
          <AomiButton size="sm" disabled={busy} onClick={onRevoke}>
            Revoke
          </AomiButton>
        )}
      </Cell>
    </>
  );
}
