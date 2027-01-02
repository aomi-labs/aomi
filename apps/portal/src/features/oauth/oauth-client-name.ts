import { useEffect, useState } from "react";
import { connectMarks } from "./connect-marks";

/** Better Auth verifies the signed request before returning public client fields. */
export function useOAuthClient(query: URLSearchParams) {
  const clientId = query.get("client_id");
  const oauthQuery = query.toString();
  const [client, setClient] = useState<{
    query: string;
    name?: string;
    expired?: boolean;
  }>();
  const [revision, retry] = useState(0);
  useEffect(() => {
    if (!clientId) return;
    const controller = new AbortController();
    performance.mark?.("aomi:oauth-request");
    fetch("/api/auth/oauth2/public-client-prelogin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      body: JSON.stringify({ client_id: clientId, oauth_query: oauthQuery }),
    })
      .then(async (response) => {
        const fields = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok || fields?.client_id !== clientId)
          return setClient({
            query: oauthQuery,
            expired: fields?.error === "invalid_signature",
          });
        const name =
          typeof fields.client_name === "string"
            ? fields.client_name
                .replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
                .trim()
                .slice(0, 100)
            : "";
        setClient({ query: oauthQuery, name: name || "Your app" });
      })
      .catch(() => {
        if (!controller.signal.aborted) setClient({ query: oauthQuery });
      });
    return () => controller.abort();
  }, [clientId, oauthQuery, revision]);
  const current = client?.query === oauthQuery ? client : undefined;
  const name = current?.name ?? "Your app";
  const redirect = current?.name
    ? URL.parse(query.get("redirect_uri") ?? "")
    : null;
  const destination =
    redirect?.origin === "null" ? redirect.protocol : redirect?.origin;
  const marks = connectMarks(destination, Boolean(clientId) && !current);
  return {
    name,
    marks,
    verification:
      !clientId || current?.expired
        ? "expired"
        : !current
          ? "loading"
          : current.name
            ? "verified"
            : "failed",
    retry: () => {
      setClient(undefined);
      retry((n) => n + 1);
    },
    purpose: {
      title: `Sign in to connect ${name === "Your app" ? "your app" : name}`,
      marks,
    },
    destination,
  };
}
