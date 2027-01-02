import { GithubLogoIcon } from "@aomi-labs/widget/icons";
import { aomiButton } from "@aomi-labs/widget/controls";
import { launch } from "@/lib/launch-client";

/** The one way into the console: GitHub's own sign-in. */
export function GitHubSignInLink() {
  return (
    <a
      href={launch.githubSigninUrl}
      className={`${aomiButton({ variant: "primary", size: "lg" })} gap-2 px-4`}
    >
      <GithubLogoIcon className="size-4" aria-hidden />
      Continue with GitHub
    </a>
  );
}
