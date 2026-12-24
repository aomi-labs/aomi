import { bounded } from "./bounded";
import { authorize } from "./auth";
import type { BuildContext } from "./context";
import { EdgeError } from "../kernel/errors";

export async function runnerRequest(request: Request, ctx: BuildContext): Promise<Response> {
  const url = new URL(request.url);
  const caller = await authorize(request, ctx, { write: request.method !== "GET" });
  const owner = caller.session.githubUserId;
  if (!owner || caller.key) throw new EdgeError(403, "forbidden");
  const action = url.pathname.slice("/api/build/runs".length);
  let method = request.method;
  let path = "/runs";
  let body;
  if (action === "/compile" && method === "POST") {
    if (!ctx.env.BUILD_RUNNER) throw new EdgeError(503, "compiler_unavailable");
    path = "/compile";
    body = await bounded(request, 32 * 1024);
  } else if (action === "" && method === "POST") {
    body = request.body;
  } else {
    let id = url.searchParams.get("id");
    if (action === "/cancel" && method === "POST") {
      const input = await request.json().catch(() => null) as { runId?: string } | null;
      id = input?.runId ?? null;
      method = "DELETE";
    } else if (method !== "GET" || !["", "/file", "/download"].includes(action)) {
      return Response.json({ error: "unsupported build operation" }, { status: 405 });
    }
    if (!id || !/^[0-9a-f-]{36}$/.test(id)) throw new EdgeError(400, "invalid_run_id");
    path += "/" + id;
    if (action === "/download") path += "/artifact";
    if (action === "/file") path += "/file?path=" + encodeURIComponent(url.searchParams.get("path") ?? "");
  }
  return ctx.env.BUILD_RUNNER!.fetch(new Request("https://build-runner.internal" + path, {
    method, body, headers: { "x-aomi-build-owner": owner, "content-type": "application/json" },
  }));
}

/** Dedicated service credential: browser sessions and builder keys are never accepted. */
export async function serviceCompileRequest(request: Request, ctx: BuildContext): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  const secret = ctx.env.BUILD_COMPILE_SECRET;
  if (!secret || !ctx.env.BUILD_RUNNER) throw new EdgeError(503, "compiler_unavailable");
  const supplied = request.headers.get("authorization") ?? "";
  const digest = (value: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const [expected, actual] = await Promise.all([digest("Bearer " + secret), digest(supplied)]);
  let difference = 0;
  const a = new Uint8Array(expected), b = new Uint8Array(actual);
  for (let i = 0; i < a.length; i++) difference |= a[i]! ^ b[i]!;
  if (difference) throw new EdgeError(401, "unauthorized");
  const raw = await bounded(request, 32 * 1024);
  let input;
  try { input = JSON.parse(await raw.text()); } catch { throw new EdgeError(400, "invalid_compile_request"); }
  if (!input || typeof input.owner_id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(input.owner_id) ||
      !input.draft || typeof input.draft !== "object" || Array.isArray(input.draft))
    throw new EdgeError(400, "invalid_compile_request");
  return ctx.env.BUILD_RUNNER.fetch(new Request("https://build-runner.internal/compile", {
    method: "POST", headers: { "x-aomi-build-owner": "account:" + input.owner_id, "content-type": "application/json" },
    body: JSON.stringify(input.draft),
  }));
}
