const key = "aomi.oauth.google";
type Pending = {
  id: string;
  path: string;
  query: string;
  expires: number;
  guestId?: string;
};

export function beginGoogle(path: string, query: string, guestId?: string) {
  const id = crypto.randomUUID();
  const exp = Number(new URLSearchParams(query).get("exp"));
  const expires = Math.min(
    Date.now() + 10 * 60_000,
    exp ? exp * 1000 : Infinity,
  );
  if (expires <= Date.now()) throw new Error("Request expired");
  sessionStorage.setItem(
    key,
    JSON.stringify({ id, path, query, expires, guestId }),
  );
  // Privy sends the current URL as its return address. Only the nonce leaves Portal.
  // Keep the router on the signed request while the SDK starts.
  try {
    History.prototype.replaceState.call(
      history,
      history.state,
      "",
      `${path}?aomi_login=${id}`,
    );
  } catch (error) {
    sessionStorage.removeItem(key);
    throw error;
  }
  return id;
}

export function takeGoogle(path: string, id: string): Pending | null {
  try {
    const pending: Pending | null = JSON.parse(
      sessionStorage.getItem(key) ?? "null",
    );
    if (!pending || pending.id !== id || pending.path !== path) return null;
    sessionStorage.removeItem(key);
    if (
      !(pending.expires > Date.now()) ||
      typeof pending.query !== "string" ||
      !new URLSearchParams(pending.query).get("client_id")
    )
      return null;
    return pending;
  } catch {
    return null;
  }
}
