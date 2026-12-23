// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { userProjectsRoute } from "./routes";
import { getGitHubSession } from "./harness";

function req(projectId?: string) {
  const url = new URL("http://localhost:3000/api/build/deployments/projects");
  if (projectId) url.searchParams.set("projectId", projectId);
  return new Request(url);
}

function sourceRow(id: number) {
  return {
    id,
    installation_id: 555,
    repository_link: `https://github.com/alice/channel-${id}`,
    github_user_id: "42",
    agents: [],
  };
}

describe("userProjectsRoute", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    getGitHubSession.mockReset();
    // The projects read cache is module state — don't leak one test's list
    // into the next.
  });

  it("401s when there is no GitHub session", async () => {
    getGitHubSession.mockResolvedValueOnce(null);
    const res = await userProjectsRoute(req());
    expect(res.status).toBe(401);
  });

  it("returns the session user's projects, scoped to the cookie's github_user_id", async () => {
    getGitHubSession.mockResolvedValueOnce({
      githubUserId: "42",
      githubLogin: "alice",
    });
    const fetchMock = vi.fn(async () =>
      Response.json({
        projects: [
          {
            id: 99,
            installation_id: 555,
            repository_link: "https://github.com/alice/channel",
            github_user_id: "42",
            agents: [
              {
                id: 5,
                name: "channel",
                is_active: true,
                loaded: true,
              },
            ],
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await userProjectsRoute(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.githubLogin).toBe("alice");
    expect(body.projects[0]).toMatchObject({
      id: 99,
      installationId: 555,
      agents: [{ id: 5, name: "channel", isActive: true, loaded: true }],
    });

    // The backend call is scoped to the session's github_user_id.
    const [url] = fetchMock.mock.calls[0];
    expect(String(url)).toContain(
      "/api/integrations/github-app/user/projects?github_user_id=42",
    );
    expect(String(url)).not.toContain("&platform=");
  });

  it("reads the exact owned Project", async () => {
    getGitHubSession.mockResolvedValueOnce({
      githubUserId: "42",
      githubLogin: "alice",
    });
    const fetchMock = vi.fn(async () => Response.json(sourceRow(99)));
    vi.stubGlobal("fetch", fetchMock);

    const res = await userProjectsRoute(req("99"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.projects).toHaveLength(1);
    expect(body.projects[0].id).toBe(99);
    expect(body.githubLogin).toBe("alice");

    const managerUrl = String(fetchMock.mock.calls[0][0]);
    expect(managerUrl).toContain(
      "/api/integrations/github-app/user/projects/99?github_user_id=42",
    );
    expect(managerUrl).not.toContain("projectId");
    expect(managerUrl).not.toContain("platform");
  });

  it("preserves the project detail without merging a second snapshot", async () => {
    getGitHubSession.mockResolvedValue({
      githubUserId: "42",
      githubLogin: "alice",
    });
    const liveAgent = {
      id: 2937808,
      name: "channel",
      is_active: true,
      loaded: true,
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes("/projects/1663?")
        ? Response.json({
            ...sourceRow(1663),
            agents: [liveAgent],
            sdk_version: null,
            sdk_versions: [],
            configuration: { status: "invalid", checked_revision: "abc" },
          })
        : Response.json({
            projects: [
              {
                ...sourceRow(1663),
                agents: [liveAgent],
                sdk_version: "5.0.0",
                sdk_versions: ["5.0.0"],
              },
            ],
          }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await userProjectsRoute(req("1663"));
    expect(res.status).toBe(200);
    const [project] = (await res.json()).projects;
    expect(project).toMatchObject({
      id: 1663,
      sdkVersion: null,
      sdkVersions: [],
      configuration: { status: "invalid" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps a detail read's own SDK stamp without a list read", async () => {
    getGitHubSession.mockResolvedValue({
      githubUserId: "42",
      githubLogin: "alice",
    });
    const fetchMock = vi.fn(async () =>
      Response.json({
        ...sourceRow(1663),
        agents: [
          {
            id: 2937808,
            name: "channel",
            is_active: true,
            loaded: true,
          },
        ],
        sdk_version: "5.1.0",
        sdk_versions: ["5.1.0"],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await userProjectsRoute(req("1663"));
    expect((await res.json()).projects[0].sdkVersion).toBe("5.1.0");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("400s on a malformed projectId", async () => {
    getGitHubSession.mockResolvedValueOnce({
      githubUserId: "42",
      githubLogin: "alice",
    });
    const res = await userProjectsRoute(req("not-a-number"));
    expect(res.status).toBe(400);
  });
});
