import { Aomi } from "@aomi-labs/client";

function draftClient() {
  return new Aomi({ baseUrl: "", guest: false }).raw;
}

export async function listDrafts(thread: string, signal: AbortSignal) {
  const response = await draftClient().requestResponse(
    "GET",
    "/api/account/package-drafts",
    {
      query: { thread_id: thread },
      signal,
    },
  );
  if (!response.ok)
    throw Error("Could not load drafts. Check your session and retry.");
  return ((await response.json()) as { drafts: PackageDraft[] }).drafts;
}

export type PackageDraft = {
  id: string;
  revision: number;
  draft: {
    publisher: string;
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
export async function checkedBundle(draft: PackageDraft): Promise<Blob> {
  const check = draft.check_result;
  if (check?.status !== "passed" || !check.digest)
    throw Error("This revision needs passing checks before publishing.");
  const response = await draftClient().requestResponse(
    "GET",
    `/api/account/package-drafts/${encodeURIComponent(draft.id)}/revisions/${draft.revision}/bundle`,
  );
  if (!response.ok)
    throw Error(
      "The checked bundle is unavailable. Refresh the draft and retry.",
    );
  const bytes = await response.arrayBuffer();
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  if (digest !== check.digest.replace(/^sha256:/, "").toLowerCase())
    throw Error("Bundle digest does not match the reviewed revision.");
  return new Blob([bytes], { type: "application/x-tar" });
}
