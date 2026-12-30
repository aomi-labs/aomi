"use client";

import { useMemo } from "react";
import { encode } from "uqr";

/**
 * A deposit QR of `address`, always dark on light: many scanners can't read it
 * the other way round. In dark it gets a white tile; in light the card does.
 */
export function AddressQr({ address }: { address: string }) {
  const { size, path } = useMemo(() => {
    const { data, size } = encode(address, { ecc: "M", border: 0 });
    let path = "";
    data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) path += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { size, path };
  }, [address]);
  return (
    <svg
      role="img"
      aria-label={`QR code for ${address}`}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="light text-aomi-fg dark:bg-aomi-raised dark:rounded-control box-content size-40 dark:p-3"
    >
      <path d={path} fill="currentColor" />
    </svg>
  );
}
