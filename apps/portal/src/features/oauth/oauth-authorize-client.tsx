import { useEffect, useRef } from "react";
import { useSearchParams } from "@/lib/navigation";
import { LoadingPane } from "@aomi-labs/widget/host-composition";
import { StandalonePage } from "@/components/shell/standalone-page";
import { useOAuthClientName } from "./oauth-client-name";

/**
 * Better Auth's login page for an OAuth client (MCP or SDK): the wallet picker
 * with the client's purpose, then back to the authorize request.
 */
export function OAuthAuthorizeClient() {
  const params = useSearchParams();
  const name = useOAuthClientName(params);
  const query = params.toString();
  return (
    <StandalonePage
      purpose={{
        title: name === "Your app" ? "Connect Aomi" : `Connect Aomi to ${name}`,
        text: "Sign in to access your Aomi account.",
      }}
    >
      <Resume query={query} />
    </StandalonePage>
  );
}

function Resume({ query }: { query: string }) {
  const resumed = useRef<string | null>(null);
  useEffect(() => {
    if (resumed.current === query) return;
    resumed.current = query;
    window.location.replace(`/api/auth/oauth2/authorize?${query}`);
  }, [query]);
  return <LoadingPane label="Continuing" className="absolute inset-0" />;
}
