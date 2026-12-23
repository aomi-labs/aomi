import { afterEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { listDrafts, checkedBundle, type PackageDraft } from "./drafts";
const draft: PackageDraft = {
  id: "draft-1",
  revision: 2,
  draft: { publisher: "alice", name: "example" },
  check_result: {
    status: "passed",
    digest: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  },
};
afterEach(() => vi.unstubAllGlobals());
it("rejects untested revisions without requesting bytes", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(
    checkedBundle({ ...draft, check_result: { status: "failed" } }),
  ).rejects.toThrow("passing checks");
  expect(fetch).not.toHaveBeenCalled();
});
it("verifies the exact reviewed revision before returning a bundle", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const fetch = vi.fn().mockResolvedValue(new Response("abc"));
  vi.stubGlobal("fetch", fetch);
  const blob = await checkedBundle(draft);
  expect(blob.size).toBe(3);
  expect(fetch).toHaveBeenCalledWith(
    "/api/account/package-drafts/draft-1/revisions/2/bundle",
    expect.objectContaining({ method: "GET" }),
  );
});
it("rejects changed bytes", async () => {
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("modified")));
  await expect(checkedBundle(draft)).rejects.toThrow("digest does not match");
});

it("scopes the draft list to the selected conversation", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ drafts: [draft] }));
  vi.stubGlobal("fetch", fetch);
  const { signal } = new AbortController();
  await expect(listDrafts("one&account=two", signal)).resolves.toEqual([draft]);
  expect(fetch).toHaveBeenCalledWith(
    "/api/account/package-drafts?thread_id=one%26account%3Dtwo",
    expect.objectContaining({ method: "GET", signal }),
  );
});
