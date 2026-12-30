import type { AomiServiceLocation } from "@aomi-labs/client";
import { markUrl, PackageMark } from "./package-mark";
import { TokenIcon } from "./token-icon";

export const networkName = (network: string) =>
  network.charAt(0).toUpperCase() + network.slice(1);

/** Display the service as the location, without inventing a chain id. */
export function serviceName({ name, network }: AomiServiceLocation) {
  return `${name} · ${networkName(network)}`;
}

/** Only an identified asset can wear a token icon. A symbol alone isn't an id. */
export function ServiceMark({
  location,
  icon,
  symbol,
  className,
}: {
  location: AomiServiceLocation;
  icon?: string | null;
  symbol?: string;
  className?: string;
}) {
  const service = markUrl(`package:${location.package}`);
  return icon || symbol ? (
    <TokenIcon
      iconUrl={icon?.startsWith("token:") ? markUrl(icon) : undefined}
      badgeUrl={service}
      symbol={symbol}
      className={className}
    />
  ) : (
    <PackageMark
      id={location.package}
      iconUrl={service}
      className={className}
    />
  );
}
