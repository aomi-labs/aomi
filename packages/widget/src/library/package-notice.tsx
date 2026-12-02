"use client";
import {
  asksForMore,
  consentScope,
  credentialLine,
  unverifiedPackageWarning,
  type AomiPackage,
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
  const scope = consentScope(row);
  const optional = new Set(
    row.slots.filter((slot) => !slot.required).map((slot) => slot.name),
  );
  const keys = scope.secrets.map(
    (slot) =>
      `${credentialLine(slot)}${slot.owner === "person" && optional.has(slot.name) ? " · optional" : ""}`,
  );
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
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2">
          <VerificationMark verified={false} />
          {row.live.release !== null && (
            <span className="type-meta text-aomi-muted">
              {row.live.version ?? `Release ${row.live.release}`}
            </span>
          )}
        </div>
        <ChainsSection chains={scope.chains} />
        <WalletSection row={row} scope={scope} />
        <SitesSection hosts={scope.sites} keys={keys} />
      </div>
    </ConfirmDialog>
  );
}
