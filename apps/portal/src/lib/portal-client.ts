import { Aomi } from "@aomi-labs/client";
import { getBackendUrl } from "@aomi-labs/widget/host-composition";

/** Same-origin Edge: the Better Auth cookie is the credential. */
export function createPortalAomi(signal?: AbortSignal): Aomi {
  return new Aomi({
    baseUrl: getBackendUrl(),
    guest: false,
    fetch: (input, init) =>
      fetch(input, {
        ...init,
        signal:
          signal && init?.signal
            ? AbortSignal.any([signal, init.signal])
            : (signal ?? init?.signal),
        credentials: "same-origin",
        cache: "no-store",
      }),
  });
}
