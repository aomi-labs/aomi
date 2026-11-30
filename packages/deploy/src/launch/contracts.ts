import type { UserProject } from "../types";

export type DeploymentProjectsResult = {
  projects: UserProject[];
  githubLogin?: string;
};
