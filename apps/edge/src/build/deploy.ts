/** Project reads and GitHub App access over the manager contract. */
import { z } from "zod";
import { EdgeError } from "../kernel/errors";
import { id } from "../kernel/route";
import { endpoint, platformSlug, type BuildRoute } from "./endpoint";
import { buildError } from "./failures";

const deployments = (name: string) => `/api/build/deployments/${name}`;

const userProjects = endpoint(
  "deployment.projects",
  "GET",
  deployments("projects"),
  {
    auth: { cliScope: "deployment:read" },
    input: z.object({
      platform: platformSlug.optional(),
      projectId: id.optional(),
    }),
    run: async ({ input, client, session, visibilityGrant }) => {
      const scope = {
        githubUserId: session.githubUserId,
        visibilityGrant: visibilityGrant ?? undefined,
      };
      return {
        projects:
          input.projectId === undefined
            ? await client.listUserProjects({
                ...scope,
                platform: input.platform,
              })
            : [
                await client.getUserProject({
                  ...scope,
                  projectId: input.projectId,
                }),
              ],
        githubLogin: session.githubLogin,
      };
    },
  },
);

const githubAppInstallations = endpoint(
  "deployment.github_app_installations",
  "GET",
  deployments("github-app"),
  {
    run: ({ client, session }) =>
      client
        .listUserGitHubAppInstallations({ githubUserId: session.githubUserId })
        .catch((error: unknown) => {
          throw new EdgeError(
            buildError(error).status,
            "Couldn’t check GitHub repository access. Try again.",
            {
              cause: error,
            },
          );
        }),
  },
);

export const DEPLOY_ROUTES: readonly BuildRoute[] = [
  userProjects,
  githubAppInstallations,
];
