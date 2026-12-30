import { expect, it, vi } from "vitest";
import { Aomi } from "./aomi";
import type { PackageDraft } from "./builder";

/** An account bearer that must never reach the cookie-only routes. */
const sdk = (fetch: typeof globalThis.fetch) =>
  new Aomi({ baseUrl: "", fetch, getAccountBearer: async () => "session" })
    .builder;
const draft: PackageDraft = {
  id: "draft/1",
  revision: 2,
  draft: { publisher: "alice", name: "example" },
  check_result: {
    status: "passed",
    digest:
      "sha256:BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD",
  },
};

it("manages project keys on the cookie session alone", async () => {
  const project = { id: "p1", name: "Shop" };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ projects: [project] }))
    .mockImplementation(async () =>
      Response.json({ project, key: "aomi_pk_1" }),
    );
  const { projects } = sdk(fetch);
  expect(await projects.list()).toEqual([project]);
  const created = { name: "Shop", daily_microusd: "5" };
  expect(await projects.create(created)).toEqual({ project, key: "aomi_pk_1" });
  await projects.rotate("p1");
  expect(await projects.revoke("p1")).toEqual(project);
  expect(
    fetch.mock.calls.map(([url, init]) => {
      expect(url).toBe("/api/developer/projects");
      expect(init.cache).toBe("no-store");
      expect(new Headers(init.headers).has("authorization")).toBe(false);
      return init.body ? JSON.parse(init.body) : null;
    }),
  ).toEqual([
    null,
    { action: "create", ...created },
    { action: "rotate", id: "p1" },
    { action: "revoke", id: "p1" },
  ]);
});

it("reports why a project change was refused", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ error: "unauthenticated" }, { status: 401 }),
    )
    .mockResolvedValueOnce(new Response("", { status: 500 }));
  const { projects } = sdk(fetch);
  await expect(projects.list()).rejects.toMatchObject({
    status: 401,
    code: "unauthenticated",
    message: "Sign in again to manage project keys.",
  });
  await expect(projects.revoke("p1")).rejects.toMatchObject({
    status: 500,
    message: "Could not update projects. Refresh before retrying.",
  });
});

it("scopes drafts to the conversation and account, and deletes one revision", async () => {
  const fetch = vi
    .fn()
    .mockImplementation(async () => Response.json({ drafts: [draft] }));
  const { drafts } = sdk(fetch);
  expect(await drafts.list()).toEqual([draft]);
  await drafts.list({ thread: "one&account=two", account: "acct" });
  await drafts.remove(draft, { account: "acct" });
  expect(
    fetch.mock.calls.map(([url, init]) => {
      expect(new Headers(init.headers).has("authorization")).toBe(false);
      return [init.method ?? "GET", url];
    }),
  ).toEqual([
    ["GET", "/api/account/package-drafts"],
    [
      "GET",
      "/api/account/package-drafts?thread_id=one%26account%3Dtwo&account=acct",
    ],
    ["DELETE", "/api/account/package-drafts/draft%2F1/at/2?account=acct"],
  ]);
  fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await expect(drafts.remove(draft, { account: "acct" })).rejects.toThrow(
    "Draft changed",
  );
});

it("returns only the bundle whose bytes were reviewed", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response("abc"))
    .mockResolvedValueOnce(new Response("modified"));
  const { drafts } = sdk(fetch);
  expect((await drafts.bundle(draft, { account: "acct" })).size).toBe(3);
  expect(fetch.mock.calls[0]![0]).toBe(
    "/api/account/package-drafts/draft%2F1/revisions/2/bundle?account=acct",
  );
  await expect(drafts.bundle(draft)).rejects.toMatchObject({
    code: "draft_digest_mismatch",
  });
  await expect(
    drafts.bundle({ ...draft, check_result: { status: "failed" } }),
  ).rejects.toThrow("passing checks");
  expect(fetch).toHaveBeenCalledTimes(2);
});
