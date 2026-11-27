import type { ReactNode } from "react";
import { GithubLogoIcon } from "@aomi-labs/widget/icons";
import { githubSigninUrl } from "@/features/deploy/client";
import { aomiButton, EmptyState } from "@aomi-labs/widget/controls";

export function LoadingPanel({ label }: { label: string }) {
  return (
    <div className="text-aomi-muted flex min-h-[260px] items-center justify-center px-4 py-10 text-center type-row font-normal">
      {label}
    </div>
  );
}

export function ErrorPanel({ message }: { message: string }) {
  return (
    <div className="text-aomi-danger flex min-h-[260px] items-center justify-center px-4 py-10 text-center type-row font-normal">
      {message}
    </div>
  );
}

/** A page with nothing to show: the shared empty state. */
export function EmptyPanel({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <EmptyState
      className="min-h-[260px]"
      title={title}
      description={description}
      action={action}
    />
  );
}

export function GitHubSignInPanel({ error }: { error?: string | null }) {
  const errorMessage =
    error === "service_auth_forbidden"
      ? "Sign-in isn't available right now. Try again later."
      : error === "exchange_failed"
        ? "GitHub sign-in failed. Try again."
        : error === "invalid_oauth_state"
          ? "Sign-in expired. Try again."
          : error === "identity_unresolved"
            ? "Could not finish GitHub sign-in. Try again."
            : null;

  return (
    <div className="flex min-h-[320px] flex-col items-center justify-center gap-4 px-4 py-10 text-center">
      <div className="border-aomi-border flex size-10 items-center justify-center rounded-full border">
        <GithubLogoIcon className="size-5" aria-hidden />
      </div>
      <div>
        <div className="type-title">Sign in with GitHub</div>
        <div className="text-aomi-muted mt-1 max-w-md type-row font-normal">
          Deployment history is scoped to repositories connected to your GitHub
          account.
        </div>
      </div>
      {errorMessage && (
        <div className="border-aomi-warning-line bg-aomi-warning-tint text-aomi-warning max-w-xl rounded-control border px-3 py-2 text-left type-row font-normal leading-6">
          {errorMessage}
        </div>
      )}
      <a
        href={githubSigninUrl}
        className={`${aomiButton({ variant: "primary" })} h-10 gap-2 px-4`}
      >
        <GithubLogoIcon className="size-4" aria-hidden />
        Continue with GitHub
      </a>
    </div>
  );
}
