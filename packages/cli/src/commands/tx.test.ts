// @vitest-environment node
import {
  CommitExpiredError,
  type Aomi,
  type CommitRefView,
} from "@aomi-labs/client";
import { expect, it } from "vitest";
import { act } from "./tx";

const SHOWN = { commit_id: "c1", version: 3 } as CommitRefView;

/** A commit whose every write answers 410, its last view being `after`. */
const expiring = (after: Partial<CommitRefView>) => {
  let view = SHOWN;
  const expire = async (): Promise<never> => {
    view = { ...SHOWN, ...after } as CommitRefView;
    throw new CommitExpiredError("HTTP 410: commit_expired");
  };
  const handle = {
    get view() {
      return view;
    },
    sign: expire,
    approve: expire,
    reject: expire,
    close: () => undefined,
  };
  return { commits: { get: async () => handle } } as unknown as Aomi;
};

it("names the transaction when a commit expires after it was broadcast", async () => {
  const aomi = expiring({
    action: {
      kind: "broadcast",
      transaction_id: "0xsent",
    } as CommitRefView["action"],
  });
  const failure = await act(aomi, SHOWN, "sign").catch(
    (error: Error) => error.message,
  );
  expect(failure).toContain("0xsent");
  expect(failure).not.toContain("nothing was signed");
});

it("claims nothing about signing when a signing commit expires with no transaction", async () => {
  const failure = await act(expiring({}), SHOWN, "sign").catch(
    (error: Error) => error.message,
  );
  expect(failure).toMatch(/^Expired/);
  expect(failure).not.toContain("nothing was signed");
});

it("says nothing was signed when an approval expires", async () => {
  await expect(act(expiring({}), SHOWN, "approve")).rejects.toThrow(
    "Expired · nothing was signed",
  );
});
