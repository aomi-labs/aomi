import { promotionBody } from "@aomi-labs/internal/release-format";
// Browser authoring and the CLI publish the same release formats through the Edge.
import type {
  ActivationCode,
  Agent,
  BuilderKey,
  IssuedCode,
  Package,
  PackageToken,
  Publisher,
  Release,
  ReleaseKind,
  ReleaseList,
  SlotStatus,
} from "./types";

import { API_PATHS } from "@/lib/api-paths";
import { HttpRequestError, readJsonResponse } from "@/lib/request-retry";
import { buildFetch } from "@/lib/session-expiry";
import { shortDigest } from "@aomi-labs/widget/controls";

export type {
  ActivationCode,
  Agent,
  AgentRelease,
  BuilderKey,
  Package,
  PackageRelease,
  PackageToken,
  Publisher,
  Release,
  ReleaseKind,
  ReleaseList,
  Source,
} from "./types";

const paths = API_PATHS.build;

async function json<T>(
  url: string,
  label: string,
  init?: RequestInit,
): Promise<T> {
  try {
    return await readJsonResponse<T>(await buildFetch(url, init), `${label} failed`);
  } catch (error) {
    if (!(error instanceof HttpRequestError)) throw error;
    const body = error.body as {
      code?: string;
      error?: string;
      message?: string;
    } | null;
    if (!body?.message) throw error;
    const code = body.code ?? body.error;
    const message = code ? `${code}: ${body.message}` : body.message;
    throw new HttpRequestError(message, error);
  }
}

function send(method: "POST" | "PUT" | "DELETE", body?: unknown): RequestInit {
  return {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

/** The name an id (`publisher/name`) is addressed by in its publisher's routes. */
export function shortName(id: string): string {
  return id.slice(id.indexOf("/") + 1);
}

/** Config order is the display order, with always-on packages first. */
export function agentPackageIds(config?: NonNullable<Agent["live"]>["manifest"]): string[] {
  return [...new Set([...(config?.packages ?? []), ...(config?.defaults ?? [])])];
}

export type AgentName = Pick<Agent["agent"], "id" | "display_name">;

export function agentsUsingPackage(agents: (Agent | undefined)[], id: string): AgentName[] {
  return agents.flatMap((agent) => {
    const config = agent?.live?.manifest;
    return agent && (config?.packages.includes(id) || config?.defaults?.includes(id))
      ? [agent.agent]
      : [];
  });
}

/** `#14 · a3f9c12`: a release number and its digest label; just `#1` without a digest. */
export function releaseLabel(release: {
  number: number;
  digest: string | null | undefined;
}): string {
  return release.digest ? `#${release.number} · ${shortDigest(release.digest)}` : `#${release.number}`;
}

export const fetchPublisher = () =>
  json<Publisher>(paths.publisher, "Publisher");

export const fetchAgent = (name: string) =>
  json<Agent>(paths.agent(name), "Agent");

export const fetchPackage = (name: string) =>
  json<Package>(paths.package(name), "Package");

export async function fetchReleases(
  kind: ReleaseKind,
  name: string,
): Promise<ReleaseList> {
  const url =
    kind === "package" ? paths.packageReleases(name) : paths.agentReleases(name);
  const raw = await json<{
    live?: number | null;
    releases?: Release[];
  }>(url, "Releases");
  return {
    live: raw.live ?? null,
    releases: raw.releases ?? [],
  };
}

/** The manager refused a promote because the live pointer moved; `live` is where it is now. */
export class LiveChanged extends Error {
  constructor(readonly live: number | null) {
    super(
      `The live release ${live == null ? "changed" : `moved to #${live}`} since this page loaded. Nothing was promoted; check the list and try again.`,
    );
    this.name = "LiveChanged";
  }
}

export async function promote(input: {
  kind: ReleaseKind;
  name: string;
  number: number;
  expectedLive: number | null;
}): Promise<{ live: number }> {
  const url =
    input.kind === "package"
      ? paths.packagePromote(input.name)
      : paths.agentPromote(input.name);
  // Manager refuses a builder-paid agent with no provider key assigned, which
  // would go live unable to answer.
  const body = {
    ...promotionBody(input),
    ...(input.kind === "agent" && { require_sponsor: true }),
  };
  try {
    return await json<{ live: number }>(url, "Promote", send("POST", body));
  } catch (error) {
    const refusal =
      error instanceof HttpRequestError
        ? (error.body as {
            code?: string;
            message?: string;
            live?: number | null;
          })
        : null;
    if (
      error instanceof HttpRequestError &&
      error.status === 409 &&
      refusal?.code === "live_changed"
    )
      throw new LiveChanged(refusal.live ?? null);
    throw error;
  }
}

export const setListing = (name: string, listed: boolean) =>
  json<{ listed: boolean }>(
    paths.packageListing(name),
    "Listing",
    send("PUT", { listed }),
  );

/** Every token the live release's contracts name, whether or not chats show it yet. */
export const fetchTokens = (name: string) =>
  json<{ tokens: PackageToken[] }>(paths.packageTokens(name), "Tokens");

/** Archiving stops chats and keeps the name and its releases. */
export const setArchived = (
  kind: ReleaseKind,
  name: string,
  archived: boolean,
) =>
  json<unknown>(
    paths.archive(kind, name),
    archived ? "Archive" : "Restore",
    send("PUT", { archived }),
  );

/** The sites that may embed an agent, beside those its aomi.yaml names. */
export const setSites = (name: string, sites: string[]) =>
  json<{ sites: string[] }>(
    paths.agentSites(name),
    "Sites",
    send("PUT", { sites }),
  );

export const setSecret = (name: string, slot: string, value: string) =>
  json<{ slot: string; status: SlotStatus }>(
    paths.packageSecret(name, slot),
    "Secret",
    send("PUT", { value }),
  );

export const fetchKeys = () => json<{ keys: BuilderKey[] }>(paths.keys, "Keys");

/** The created key, whose `key` is shown once and never again. */
export const createKey = (input: {
  label: string;
  capabilities: string[];
  publisher?: string;
}) =>
  json<BuilderKey & { key: string }>(
    paths.keys,
    "Create key",
    send("POST", input),
  );

export const revokeKey = (id: number) =>
  json<{ ok: true }>(paths.keys, "Revoke key", send("DELETE", { id }));

/** A manager call whose refusal reads as the manager's `message`. */
async function managed<T>(
  url: string,
  label: string,
  init?: RequestInit,
): Promise<T> {
  try {
    return await json<T>(url, label, init);
  } catch (error) {
    if (!(error instanceof HttpRequestError)) throw error;
    const message = (error.body as { message?: string } | undefined)?.message;
    if (!message) throw error;
    throw new HttpRequestError(message, { status: error.status });
  }
}

export const fetchCodes = (name: string) =>
  managed<{ codes: ActivationCode[] }>(paths.packageCodes(name), "Codes");

/** A new code for people, or for one agent; its `code` is shown once and never again. */
export const issueCode = (name: string, agent?: string) =>
  managed<IssuedCode>(
    paths.packageCodes(name),
    "New activation code",
    send("POST", agent ? { agent } : {}),
  );

export const revokeCode = (name: string, id: number) =>
  managed<{ revoked: number }>(
    paths.packageCode(name, id),
    "Revoke code",
    send("DELETE"),
  );

export const removeGrant = (name: string, id: number) =>
  managed<{ revoked: boolean }>(
    paths.packageGrant(name, id),
    "Remove access",
    send("DELETE"),
  );

export async function buildBundle(input: {
  publisher: string; name: string; version: string; description: string; skill: string;
  rust?: string; fixture?: unknown;
}) {
  const response = await buildFetch(paths.compile, send("POST",input));
  if (!response.ok || !response.headers.get("content-type")?.startsWith("application/x-tar")) {
    const body = await response.json().catch(()=>null);
    throw new Error(response.status === 413 ? "Keep your source under 32 KB." :
      response.status === 503 ? "The compiler is offline. Retry later or use the CLI." :
      body?.message || body?.error || "Build failed. Check your source and retry.");
  }
  return { bundle: await response.blob(), tests: Number(response.headers.get("x-aomi-tests")), digest: response.headers.get("x-aomi-digest") };
}

type PublishedRelease = {release: { number: number; digest?: string }; warnings?: string[]};
export const publishBundle = (id:string, bundle:Blob) =>
  json<PublishedRelease>(paths.packageReleases(id),"Publish package",{method:"POST",body:bundle});

/** Who pays for an agent's model usage: each person, or the builder's provider key. */
export type ModelCost = NonNullable<Agent["live"]>["manifest"]["model_cost"];

export function publishVoice(publisher:string,name:string,packages:string[],instructions:string,modelCost:ModelCost) {
  const voice = "agents/"+name+".md";
  // JSON is a YAML document, including for slugs or names that resemble YAML scalars.
  const root = JSON.stringify({ project:{publisher}, packages:[], agents:[
    {name,display_name:name,voice,packages,model_cost:modelCost,audience:"public"}
  ]});
  return json<PublishedRelease>(paths.agentReleases(publisher+"/"+name),"Publish agent",
    send("POST",{root,files:{[voice]:instructions}}));
}
