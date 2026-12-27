import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { GitHubAppInstallationsResult } from "@aomi-labs/deploy";

vi.mock("./use-github-app", () => ({
  useGitHubAppInstallations: vi.fn(),
}));
vi.mock("@/lib/launch-client", () => ({
  launch: {
    githubAppInstallUrl: vi.fn(),
    githubSigninUrl: "/api/auth/github",
  },
}));

import { launch } from "@/lib/launch-client";
import { useGitHubAppInstallations } from "./use-github-app";
import { SettingsGitHubAppPanel } from "./settings-github-app-panel";

const useGitHubAppMock = vi.mocked(useGitHubAppInstallations);
const settingsUrl = "https://github.com/settings/installations/139189936";

function report(): GitHubAppInstallationsResult {
  return {
    status: "ok",
    repositories: [
      {
        projectId: 7,
        githubRepo: "builder/repo-x",
        settingsUrl,
        status: "ok",
      },
    ],
  };
}

function ready(value: GitHubAppInstallationsResult, refetch = vi.fn()) {
  useGitHubAppMock.mockReturnValue({
    state: { status: "ready", report: value },
    refetch,
    refetching: false,
  });
  return refetch;
}

describe("SettingsGitHubAppPanel", () => {
  beforeEach(() => {
    useGitHubAppMock.mockReset();
  });

  it("shows connected source repositories and never platform infrastructure", () => {
    const refetch = ready(report());
    render(<SettingsGitHubAppPanel />);

    expect(useGitHubAppMock).toHaveBeenCalledWith();
    expect(screen.getByText("builder/repo-x")).toBeTruthy();
    expect(screen.queryByText("community")).toBeNull();
    expect(screen.queryByText("aomi-labs/community-agents")).toBeNull();
    expect(screen.getByText("Connected")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Manage/ })).toHaveAttribute(
      "href",
      settingsUrl,
    );
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("shows the source permission action without exposing internal repos", () => {
    const value = report();
    value.status = "action_required";
    value.repositories[0].status = "missing_permissions";
    ready(value);
    render(<SettingsGitHubAppPanel />);

    expect(screen.getByText("Needs permission")).toBeTruthy();
    expect(screen.getByText(/Contents: read/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Fix/ })).toHaveAttribute(
      "href",
      settingsUrl,
    );
  });

  it("explains when there are no connected repositories", () => {
    ready({ status: "ok", repositories: [] });
    render(<SettingsGitHubAppPanel />);

    expect(screen.getByText("No repos connected yet")).toBeTruthy();
    expect(screen.queryByText("Connected")).toBeNull();
  });

  it("opens GitHub to add another repo", () => {
    vi.mocked(launch.githubAppInstallUrl).mockReturnValue(
      new Promise(() => {}),
    );
    ready(report());
    render(<SettingsGitHubAppPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Add a repo" }));
    expect(launch.githubAppInstallUrl).toHaveBeenCalledWith({
      repo: undefined,
      returnTo: `${window.location.origin}/settings/general#github-app`,
    });
  });

  it("asks for GitHub sign-in before reading anything", () => {
    useGitHubAppMock.mockReturnValue({
      state: { status: "signed_out" },
      refetch: vi.fn(),
      refetching: false,
    });
    render(<SettingsGitHubAppPanel />);

    expect(screen.getByText("Sign in with GitHub")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
  });
});
