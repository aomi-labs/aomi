"use client";

import { useMemo } from "react";
import { encode } from "uqr";

/** A deposit QR of `address`, in the theme's ink on the card's surface; the card is its quiet zone. */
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
      className="text-aomi-fg size-40"
    >
      <path d={path} fill="currentColor" />
    </svg>
  );
}
