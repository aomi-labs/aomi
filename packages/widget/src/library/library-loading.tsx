import { cn } from "@/lib/cn";
import { LoadingLine, loadingIn } from "@/ui/aomi/loading-pane";
import { FadeNext } from "@/ui/aomi/motion";

/** Name and description widths, so the rows read as a list of packages. */
const WIDTHS = [
  ["w-28", "w-3/5"],
  ["w-24", "w-4/5"],
  ["w-32", "w-3/4"],
] as const;

function RowsLoading({ rows }: { rows: number }) {
  return Array.from({ length: rows }, (_, row) => {
    const [name, description] = WIDTHS[row % WIDTHS.length]!;
    return (
      <div key={row} className="flex min-h-14 items-center gap-3 px-2.5 py-2">
        <LoadingLine className="rounded-control size-8 shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <LoadingLine className={name} />
          <LoadingLine className={cn("h-2.5", description)} />
        </span>
      </div>
    );
  });
}

/** `CatalogRow`s under their section titles, before the packages arrive. */
export function LibraryListLoading() {
  return (
    <div role="status" aria-label="Loading library" className={loadingIn}>
      <div className="mt-4 flex min-h-7 items-center">
        <LoadingLine className="w-28" />
      </div>
      <div className="mt-2 space-y-0.5">
        <RowsLoading rows={3} />
      </div>
      <div className="border-aomi-border mt-3 border-t pt-3">
        <div className="flex min-h-7 items-center">
          <LoadingLine className="w-32" />
        </div>
        <div className="mt-2 space-y-0.5">
          <RowsLoading rows={6} />
        </div>
      </div>
      <FadeNext />
    </div>
  );
}

/** The sidebar's networks: the filter rows without their names. */
export function LibraryNetworksLoading() {
  return (
    <div
      aria-hidden
      className={cn(
        "border-aomi-border mt-5 hidden border-t pt-4 md:block",
        loadingIn,
      )}
    >
      <span className="type-row text-aomi-muted px-2.5">Networks</span>
      <div className="mt-2 space-y-1">
        {["w-16", "w-10", "w-16", "w-20", "w-14", "w-20", "w-24", "w-12"].map(
          (width, row) => (
            <div
              key={row}
              className="flex h-[34px] items-center gap-2.5 px-2.5"
            >
              <LoadingLine className="size-[1.1rem] shrink-0 rounded-full" />
              <LoadingLine className={width} />
              <LoadingLine className="ml-auto w-4" />
            </div>
          ),
        )}
      </div>
    </div>
  );
}

/** The detail panel's column, held open so the list never changes width. */
export function LibraryDetailLoading() {
  return (
    <aside
      aria-hidden
      className="border-aomi-border flex min-h-0 flex-col border-l"
    >
      <div className={cn("flex flex-1 flex-col gap-6 p-6", loadingIn)}>
        <div>
          <div className="flex items-center gap-3">
            <LoadingLine className="rounded-control size-12 shrink-0" />
            <span className="flex flex-col gap-2">
              <LoadingLine className="h-5 w-32" />
              <LoadingLine className="w-20" />
            </span>
          </div>
          <LoadingLine className="mt-4 w-4/5" />
        </div>
        {[2, 3].map((lines) => (
          <div key={lines} className="flex flex-col gap-4">
            <LoadingLine className="w-24" />
            {Array.from({ length: lines }, (_, line) => (
              <span key={line} className="flex items-center gap-2.5">
                <LoadingLine className="size-4" />
                <LoadingLine className="w-28" />
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="border-aomi-border min-h-14 border-t" />
    </aside>
  );
}
