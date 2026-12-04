"use client";
import {
  credentialLine,
  packageReview,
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
 * Before a not verified package turns on: what it can do, in the detail
 * panel's sections, with where each key goes. What doesn't read whole can't
 * be confirmed, and it says so. Cancelling changes nothing.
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
  const { scope, unreadable } = packageReview(row);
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
      onConfirm={() => scope && onConfirm(row)}
      confirmDisabled={!scope}
      title={`Turn on ${row.display_name}?`}
      description={unreadable ?? unverifiedPackageWarning}
      cancelLabel="Cancel"
      confirmLabel="Turn on"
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
