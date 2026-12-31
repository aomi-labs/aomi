import { AccountCreditsTransport } from "../account/credits";
import type { RequestResponse } from "../account/graph";
import { AomiApiError, AomiError, apiErrorFields } from "../api-error";

/** A project a backend prepares unsigned transactions for. */
export type AomiProject = {
  id: string;
  name: string;
  /** What its key may spend per UTC day. */
  daily_microusd: string;
  created_at: string;
  revoked_at: string | null;
};
/** `key` is shown once and never again. */
export type AomiProjectKey = { project: AomiProject; key: string };

export type PackageDraft = {
  id: string;
  revision: number;
  thread_id?: string;
  draft: {
    publisher?: string;
    name: string;
    version?: string;
    description?: string;
    skill?: string;
    rust?: string;
    fixture?: unknown;
  };
  check_result?: {
    status: "unchecked" | "passed" | "failed";
    digest?: string;
    tests?: number;
    error?: string;
  };
};

/** Sends the origin's own cookies and nothing else. */
export type CookieFetch = (
  path: string,
  init?: RequestInit,
) => Promise<Response>;

async function accepted(
  response: Response,
  code: string,
  message: string,
): Promise<Response> {
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  throw new AomiApiError(
    response.status,
    apiErrorFields(body).code ?? code,
    message,
  );
}

/** `aomi.builder.projects`: project keys. The portal's own cookie session only. */
export class AomiProjects {
  constructor(private readonly fetch: CookieFetch) {}

  async list(options: { signal?: AbortSignal } = {}): Promise<AomiProject[]> {
    return (await this.send<{ projects: AomiProject[] }>(options)).projects;
  }

  create(input: {
    name: string;
    daily_microusd: string;
  }): Promise<AomiProjectKey> {
    return this.change({ action: "create", ...input });
  }

  /** Replace the key. The current one stops working at once. */
  rotate(id: string): Promise<AomiProjectKey> {
    return this.change({ action: "rotate", id });
  }

  async revoke(id: string): Promise<AomiProject> {
    return (await this.change({ action: "revoke", id })).project;
  }

  private change(body: object): Promise<AomiProjectKey> {
    return this.send({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  private async send<T>(init: RequestInit): Promise<T> {
    const response = await this.fetch("/api/developer/projects", {
      cache: "no-store",
      ...init,
    });
    return (
      await accepted(
        response,
        "projects_request_failed",
        [401, 403].includes(response.status)
          ? "Sign in again to manage project keys."
          : "Could not update projects. Refresh before retrying.",
      )
    ).json();
  }
}

const DRAFTS = "/api/account/package-drafts";
const draftPath = (path: string, query: Record<string, string | undefined>) => {
  const params = new URLSearchParams(
    Object.entries(query).flatMap(([key, value]) =>
      value ? [[key, value]] : [],
    ),
  );
  return `${DRAFTS}${path}${`?${params}`.replace(/\?$/, "")}`;
};

/** `aomi.builder.drafts`: package drafts, on Aomi Build's own cookie session.
 * `account` names the account they belong to. */
export class AomiPackageDrafts {
  constructor(private readonly fetch: CookieFetch) {}

  async list({
    thread,
    account,
    signal,
  }: {
    thread?: string;
    account?: string;
    signal?: AbortSignal;
  } = {}): Promise<PackageDraft[]> {
    const response = await accepted(
      await this.fetch(draftPath("", { thread_id: thread, account }), {
        signal,
      }),
      "drafts_unavailable",
      "Could not load drafts. Check your session and retry.",
    );
    return ((await response.json()) as { drafts: PackageDraft[] }).drafts;
  }

  /** The tar of a revision that passed its checks, held to the digest reviewed. */
  async bundle(
    draft: PackageDraft,
    options: { account?: string } = {},
  ): Promise<Blob> {
    const check = draft.check_result;
    if (check?.status !== "passed" || !check.digest)
      throw new AomiError(
        "draft_unchecked",
        "This revision needs passing checks before publishing.",
      );
    const response = await accepted(
      await this.fetch(
        draftPath(
          `/${encodeURIComponent(draft.id)}/revisions/${draft.revision}/bundle`,
          options,
        ),
      ),
      "draft_bundle_unavailable",
      "The checked bundle is unavailable. Refresh the draft and retry.",
    );
    const bytes = await response.arrayBuffer();
    const digest = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    if (digest !== check.digest.replace(/^sha256:/, "").toLowerCase())
      throw new AomiError(
        "draft_digest_mismatch",
        "Bundle digest does not match the reviewed revision.",
      );
    return new Blob([bytes], { type: "application/x-tar" });
  }

  /** Delete exactly this revision; one edited since is refused. */
  async remove(
    draft: Pick<PackageDraft, "id" | "revision">,
    options: { account: string },
  ): Promise<void> {
    await accepted(
      await this.fetch(
        draftPath(
          `/${encodeURIComponent(draft.id)}/at/${draft.revision}`,
          options,
        ),
        { method: "DELETE" },
      ),
      "draft_changed",
      "Draft changed or unavailable. Refresh and try again.",
    );
  }
}

/** `aomi.builder`: what a builder manages in the Portal and Aomi Build. */
export class AomiBuilder {
  /** A builder's own credits (Build's GitHub session). */
  readonly credits: AccountCreditsTransport;
  readonly projects: AomiProjects;
  readonly drafts: AomiPackageDrafts;

  constructor(request: RequestResponse, fetch: CookieFetch) {
    this.credits = new AccountCreditsTransport(request, "/v1/builder/credits");
    this.projects = new AomiProjects(fetch);
    this.drafts = new AomiPackageDrafts(fetch);
  }
}
