import { useEffect, useState } from "react";
import { aomiButton, PackageTile } from "@aomi-labs/widget/host-composition";

import { checkIcon } from "./icon-rule";
import { Card } from "./ui";

type Checked = { name: string; url: string } | { name: string; error: string };

/**
 * The package's icon as the Library draws it, and a check for a new one. The
 * icon ships in the repo (`package.icon` in aomi.yaml); this runs the
 * release check's icon rule before the builder commits it.
 */
export function IconCard({
  id,
  iconUrl,
}: {
  id: string;
  iconUrl: string | null;
}) {
  const [checked, setChecked] = useState<Checked | null>(null);
  const preview = checked && "url" in checked ? checked.url : null;
  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  const check = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const error = checkIcon(file.name, bytes);
    setChecked(
      error
        ? { name: file.name, error }
        : {
            name: file.name,
            url: URL.createObjectURL(
              new Blob([bytes], { type: "image/svg+xml" }),
            ),
          },
    );
  };

  return (
    <Card title="Icon">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <PackageTile id={id} iconUrl={preview ?? iconUrl} />
        <span className="type-meta text-aomi-muted">
          A square SVG, up to 32 KB
        </span>
        <label
          className={`${aomiButton({ size: "sm" })} focus-within:ring-aomi-ring ml-auto cursor-pointer focus-within:ring-2`}
        >
          Check
          <input
            type="file"
            accept=".svg,image/svg+xml"
            aria-label="SVG icon"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void check(file);
            }}
          />
        </label>
        {checked && "error" in checked ? (
          <span role="alert" className="text-aomi-danger type-meta basis-full">
            {checked.name}: {checked.error}
          </span>
        ) : checked ? (
          <span className="text-aomi-muted type-meta basis-full">
            {checked.name} passes. Commit it and set <code>icon</code> in
            aomi.yaml.
          </span>
        ) : null}
      </div>
    </Card>
  );
}
