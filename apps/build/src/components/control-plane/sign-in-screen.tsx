import { useLocation } from "@tanstack/react-router";
import { GithubLogoIcon } from "@aomi-labs/widget/icons";

import { AomiMark } from "@aomi-labs/widget/host-composition";
import { aomiButton } from "@aomi-labs/widget/controls";
import { BuildLogo } from "@/components/brand/build-logo";
import { DevSignIn } from "@/components/dev-sign-in";
import { githubSigninUrl } from "@/features/deploy/client";

/** The Edge's `github_error` codes, as a builder should read them. */
const GITHUB_ERRORS: Record<string, string> = {
  invalid_oauth_state:
    "That GitHub sign-in expired or started in another tab. Try again.",
  service_auth_forbidden:
    "Aomi could not confirm your GitHub sign-in. Try again in a few minutes.",
};

function githubErrorMessage(code: string | null): string | null {
  if (!code) return null;
  return GITHUB_ERRORS[code] ?? "GitHub sign-in did not finish. Try again.";
}

/** What a signed-out visitor sees in place of the console. */
export function SignInScreen() {
  const error = githubErrorMessage(
    useLocation({
      select: (location) =>
        new URLSearchParams(location.searchStr).get("github_error"),
    }),
  );
  return (
    <div className="bg-aomi-bg text-aomi-fg flex min-h-screen flex-col">
      <div className="flex px-5 py-4">
        <BuildLogo />
      </div>
      <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6">
        <AomiMark className="size-11" />
        <h1 className="type-display text-center">
          What will you build?
        </h1>
        <div className="border-aomi-border bg-aomi-raised rounded-shell shadow-modal w-full max-w-[400px] border">
          <div className="flex flex-col gap-1 px-5 pb-3 pt-5">
            <h2 className="type-title">Sign in to Aomi Build</h2>
            <p className="type-meta text-aomi-muted">
              Publish packages and agents from your GitHub repositories.
            </p>
          </div>
          <div className="flex flex-col gap-3 px-5 pb-5">
            {error && (
              <p role="alert" className="type-meta text-aomi-danger">
                {error}
              </p>
            )}
            <a
              href={githubSigninUrl}
              className={`${aomiButton({ variant: "primary" })} h-10 gap-2`}
            >
              <GithubLogoIcon className="size-4" aria-hidden />
              Continue with GitHub
            </a>
            <DevSignIn />
            <p className="type-meta text-aomi-muted text-center">
              Aomi only reads the repositories you choose. You can change that
              in GitHub at any time.
            </p>
          </div>
        </div>
      </main>
      <footer className="type-meta text-aomi-muted flex justify-center gap-4 p-5">
        <a
          href="https://aomi.dev/docs"
          target="_blank"
          rel="noreferrer"
          className="hover:text-aomi-fg"
        >
          Docs
        </a>
      </footer>
    </div>
  );
}
