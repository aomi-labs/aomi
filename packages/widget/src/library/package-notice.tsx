"use client";
import {
  asksForMore,
  credentialLine,
  packageReview,
  unverifiedPackageWarning,
  type AomiPackage,
  type AomiPackageAcceptance,
} from "@aomi-labs/client";
import { ConfirmDialog } from "@/ui/aomi/confirm-dialog";
import { VerificationMark } from "./catalog-row";
import {
  ChainsSection,
  SitesSection,
  WalletSection,
} from "./library-detail-panel";

/**
 * Before a not verified package turns on, or when its live release asks for
 * more than the person accepted: what it can do (only what is new on a
 * re-consent), in the detail panel's sections, with where each key goes.
 * What doesn't read whole can't be confirmed, and it says so. Cancelling
 * changes nothing.
 */
export function PackageNotice({
  row,
  onCancel,
  onConfirm,
}: {
  row: AomiPackage | null;
  onCancel: () => void;
  onConfirm: (row: AomiPackage, accept: AomiPackageAcceptance) => void;
}) {
  if (!row) return null;
  const updating = asksForMore(row);
  const { scope, accept, unreadable } = packageReview(row);
  const optional = new Set(
    row.slots.filter((slot) => !slot.required).map((slot) => slot.name),
  );
  const keys = scope?.secrets.map(
    (slot) =>
      `${credentialLine(slot)}${slot.owner === "person" && optional.has(slot.name) ? " · optional" : ""}`,
  );
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      onConfirm={() => accept && onConfirm(row, accept)}
      confirmDisabled={!accept}
      title={
        updating
          ? `${row.display_name} asks for more`
          : `Turn on ${row.display_name}?`
      }
      description={unreadable ?? unverifiedPackageWarning}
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
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2">
          <VerificationMark verified={false} />
          {row.live.release !== null && (
            <span className="type-meta text-aomi-muted">
              {row.live.version ?? `Release ${row.live.release}`}
            </span>
          )}
        </div>
        {scope && (
          <>
            <ChainsSection chains={scope.chains} />
            <WalletSection row={row} scope={scope} />
            <SitesSection hosts={scope.sites} keys={keys} />
          </>
        )}
      </div>
    </ConfirmDialog>
  );
}
