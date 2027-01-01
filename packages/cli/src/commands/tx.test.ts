// @vitest-environment node
import {
  CommitExpiredError,
  type Aomi,
  type CommitRefView,
} from "@aomi-labs/client";
import { expect, it } from "vitest";
import { act, outcome } from "./tx";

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

it("states the network fee only when the wallet paid it", () => {
  const paid = (payer: "wallet" | "sponsor") =>
    outcome({
      ...SHOWN,
      state: "confirmed",
      chain_family: "evm",
      chain_ref: "8453",
      transaction_id: "0xdone",
      network_fee: { amount: "0.0000013", payer },
    } as CommitRefView);
  expect(paid("wallet")).toBe("Confirmed · 0xdone · network fee 0.0000013 ETH");
  expect(paid("sponsor")).toBe("Confirmed · 0xdone");
});

it("says what Aomi still sends, and that it is tried again", () => {
  const view = (extra: object) =>
    outcome({
      commit_id: "cmt_1",
      state: "awaiting_broadcast",
      signing_mode: "auto",
      ...extra,
    } as unknown as CommitRefView);
  const failure_code = "commit_send_insufficient_funds";
  expect(view({})).toMatch(/^Aomi is signing;/);
  expect(view({ failure_code })).toMatch(/^Trying again;/);
  // It was made, and never went out.
  expect(
    view({ state: "failed", failure_code, transaction_id: "0xmade" }),
  ).toContain("The wallet can’t pay the network fee.");
});
