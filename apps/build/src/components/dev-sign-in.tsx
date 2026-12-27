import { cn } from "@aomi-labs/widget";
import { aomiButton } from "@aomi-labs/widget/controls";
import { useGitHubSession } from "@/components/control-plane/github-session-context";
import { API_PATHS } from "@/lib/api-paths";

/** Local development only: sign in as the Edge's configured test builder, without GitHub. */
export function DevSignIn() {
  const { account } = useGitHubSession();
  if (!account.devSignIn || account.signedIn) return null;
  return (
    <a
      href={API_PATHS.build.auth.github.devSignIn}
      className={cn(
        aomiButton(),
        "bg-aomi-surface text-aomi-fg hover:bg-aomi-hover h-10 font-normal",
      )}
    >
      Sign in as test builder (local)
    </a>
  );
}
