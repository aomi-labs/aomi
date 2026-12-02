"use client";
import {
  asksForMore,
  capabilityLines,
  packageCapabilities,
  unverifiedPackageWarning,
  type AomiPackage,
} from "@aomi-labs/client";
import { ConfirmDialog } from "@/ui/aomi/confirm-dialog";
import { VerificationMark } from "./catalog-row";
import { personSlots } from "./model";

/**
 * Before a not verified package turns on, or when its live release asks for
 * more than the person accepted: what it may do, from the server's summary.
 * Cancelling changes nothing.
 */
export function PackageNotice({
  row,
  onCancel,
  onConfirm,
}: {
  row: AomiPackage | null;
  onCancel: () => void;
  onConfirm: (row: AomiPackage) => void;
}) {
  if (!row) return null;
  const updating = asksForMore(row);
  const slots = !updating ? personSlots(row) : [];
  const required = slots.filter((slot) => slot.required).map((s) => s.name);
  const optional = slots
    .filter((slot) => !slot.required)
    .map((slot) => `${slot.name} · optional`);
  const lines = [
    ...(updating && row.new_capabilities
      ? capabilityLines(row.new_capabilities, true)
      : capabilityLines(packageCapabilities(row))),
    ...(required.length ? [`Needs your secret: ${required.join(", ")}`] : []),
    ...(optional.length ? [`Add your own secret: ${optional.join(", ")}`] : []),
  ];
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      onConfirm={() => onConfirm(row)}
      title={
        updating
          ? `${row.display_name} asks for more`
          : `Turn on ${row.display_name}?`
      }
      description={unverifiedPackageWarning}
      cancelLabel={
        updating
          ? row.running?.version
            ? `Keep using ${row.running.version}`
            : "Keep current choice"
          : "Cancel"
      }
      confirmLabel={
        updating
          ? `Allow ${row.live.version ?? `release ${row.live.release}`}`
          : "Turn on"
      }
    >
      <div className="space-y-2">
        <VerificationMark verified={false} />
        {row.live.release !== null && (
          <span className="type-meta text-aomi-muted ml-2">
            {row.live.version ?? `Release ${row.live.release}`}
          </span>
        )}
        {lines.length ? (
          <ul className="type-control space-y-1">
            {lines.map((line) => (
              <li key={line} className="[overflow-wrap:anywhere]">
                {line}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </ConfirmDialog>
  );
}
