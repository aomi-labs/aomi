import { useEffect, useState } from "react";

/** Better Auth verifies the signed request before returning public client fields. */
export function useOAuthClient(query: URLSearchParams) {
  const clientId = query.get("client_id");
  const oauthQuery = query.toString();
  const [client, setClient] = useState<{ query: string; name: string }>();
  useEffect(() => {
    if (!clientId) return;
    const controller = new AbortController();
    performance.mark?.("aomi:oauth-request");
    fetch("/api/auth/oauth2/public-client-prelogin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      signal: controller.signal,
      body: JSON.stringify({ client_id: clientId, oauth_query: oauthQuery }),
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((fields: { client_name?: unknown } | null) => {
        if (!fields || controller.signal.aborted) return;
        const name =
          typeof fields.client_name === "string"
            ? fields.client_name
                .replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
                .trim()
                .slice(0, 100)
            : "";
        setClient({ query: oauthQuery, name: name || "Your app" });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [clientId, oauthQuery]);
  const current = client?.query === oauthQuery ? client : undefined;
  const name = current?.name ?? "Your app";
  const redirect = current && URL.parse(query.get("redirect_uri") ?? "");
  return {
    name,
    purpose: {
      title: name === "Your app" ? "Connect Aomi" : `Connect Aomi to ${name}`,
      text: "Sign in to access your Aomi account.",
    },
    destination:
      redirect?.origin === "null" ? redirect.protocol : redirect?.origin,
  };
}
