import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  AccountGraphResponse,
  AccountGraphWallet,
  Workflow,
  EventPage,
} from "../../packages/client/src";
import { testIds } from "../../packages/widget/src/test-ids";
import { inspectTrace } from "./trace-inspection";

type SavedPage = Omit<EventPage, "cursor"> & {
  cursor: string | { stream_epoch: string; event_sequence: number };
};
type Report = {
  session: string;
  case: { id: string; prompts: string[] };
  tag: string;
  which: string;
  restored: SavedPage[];
  workflows?: Workflow[];
  wallets: {
    id: string;
    address: string;
    family: "evm" | "svm";
    label: string;
  }[];
};

// The local backend records EventPosition. The Agent API wraps it in
// event-v1 and passes the events and commit displays through unchanged.
function clientPage(page: SavedPage): EventPage {
  const cursor =
    typeof page.cursor === "string"
      ? page.cursor
      : "event-v1." +
        Buffer.from(
          JSON.stringify({
            version: 1,
            session_id: page.session_id,
            ...page.cursor,
          }),
        ).toString("base64url");
  return { ...page, cursor };
}

function accountFixture(input: Report) {
  // Aggregated portfolio rows may carry only a count. Never guess which
  // account a reference means from the first chip in the transcript.
  const wallets: AccountGraphWallet[] = input.wallets.map(
    ({ id, family, address, label }) => ({
      id: id.replace(/^w_/, ""),
      family,
      address,
      kind: "external",
      linkedVia: family === "evm" ? "siwe" : "siws",
      label,
      walletApp: label,
      capability: "read",
    }),
  );
  const user = { id: "synthetic", displayName: "Aomi Test" };
  return {
    user,
    linkedAccounts: [],
    wallets,
    session: { carrier: "better_auth", betterAuthUserId: user.id },
  } satisfies AccountGraphResponse;
}

test("restores synthetic activity in the local Portal", async ({
  page,
  context,
  baseURL,
}, info) => {
  const src = process.env.AOMI_TRACE_PLAYWRIGHT_INPUT!;
  const path = (name: string) =>
    join(
      process.env.AOMI_TRACE_PLAYWRIGHT_OUTPUT!,
      info.project.name + "-" + name,
    );
  const input: Report = JSON.parse(readFileSync(src, "utf8"));
  const id = input.session;
  const pages = input.restored.map(clientPage);
  // The Portal streams subsequent pages. This capture deliberately blocks
  // live traffic and only accepts a complete, single-page replay.
  if (
    !id ||
    pages.length !== 1 ||
    pages[0]!.session_id !== id ||
    pages[0]!.has_more
  )
    throw new Error("Provide one complete synthetic history page");
  const account = accountFixture(input);
  const commits = [
    ...new Map((pages[0]!.commits ?? []).map((c) => [c.commit_id, c])).values(),
  ];
  const pending = commits.some((commit) => commit.state === "needs_signature");
  const session = {
    id,
    title: input.case.prompts[0],
    updatedAt: Date.now(),
    archived: false,
    origin: "portal",
  };
  const blocked = new Set<string>();
  const errors: string[] = [];
  const marks: Record<
    string,
    { status: number; type: string; sha256: string }
  > = {};
  const actions = pages
    .flatMap((page) => page.events)
    .filter((event) => event.type === "action");
  const waitingActions = [
    ...new Map(actions.map((a) => [a.id, a])).values(),
  ].filter((action) => action.state === "pending");
  const waiting = waitingActions.length > 0;
  // A clarification can be the entire turn. Accept zero rows only for a
  // pending text question with no other tool activity to display.
  const request = waitingActions.length === 1 && waitingActions[0]!.request;
  const question =
    !pending &&
    request &&
    request.type === "user_input" &&
    request.kind === "form" &&
    request.fields[0]?.field_type === "text" &&
    !pages[0]!.events.some(
      (e) =>
        e.type === "message" &&
        e.turn_id === waitingActions[0]!.turn_id &&
        e.tool_name &&
        e.tool_name !== "ask_user",
    )
      ? request.fields[0].label
      : undefined;
  let subscriptions = 0;
  let historyRequests = 0;
  let stale = false;
  await context.routeWebSocket(/.*/, () => {});
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname;
    if (u.origin !== baseURL) {
      blocked.add("external " + u.host);
      return route.abort();
    }
    if (req.method() === "HEAD" && p.startsWith("/chat/"))
      return route.fulfill({ status: 200 });
    if (req.method() !== "GET") {
      blocked.add(req.method() + " " + p);
      return route.abort();
    }
    if (!/^\/(?:api|v1)\//.test(p)) return route.continue();
    if (/^\/api\/(tokens|packages)\/[^/]+\/icon$/.test(p)) {
      const response = await route.fetch({ maxRedirects: 0 });
      marks[p] = {
        status: response.status(),
        type: response.headers()["content-type"] ?? "",
        sha256: createHash("sha256")
          .update(await response.body())
          .digest("hex"),
      };
      return route.fulfill({ response });
    }
    const json = (body: unknown) => route.fulfill({ json: body });
    if (
      p === "/api/public/catalog/packages" ||
      p === "/api/public/catalog/models"
    )
      return route.continue();
    if (p === "/api/auth/get-session")
      return json({
        user: account.user,
        session: { id: "synthetic", userId: account.user.id },
      });
    if (p === "/v1/account") return json(account);
    if (p === "/api/account")
      return json({
        user: {
          user_id: account.user.id,
          agents: [],
          tier: "free",
          status: "active",
        },
        auth_providers: [],
        user_accounts: [],
        signing_policies: [],
        delegated_accounts: [],
        operating_accounts: [],
        onchain_policy_bindings: [],
      });
    // Only include definitions captured for this synthetic viewer.
    if (p === "/api/account/workflows" && !u.search)
      return json({ workflows: input.workflows ?? [], runs: [] });
    if (p === "/api/account/scheduled-intents")
      return json({ scheduled_threads: [] });
    if (p === "/api/account/packages")
      return json({
        agent: { id: "synthetic", display_name: "Aomi" },
        packages: [],
      });
    if (
      p === "/v1/account/transaction-safety" ||
      p === "/v1/account/transaction-safety/threads/" + id
    )
      return json({
        mode: "balanced",
        revision: 1,
        scope: p.endsWith(id) ? "thread" : "account_default",
        source: "default",
      });
    if (p === "/v1/account/credits")
      return json({
        period_utc_month: new Date().toISOString().slice(0, 7),
        included: {
          limit_microusd: 10000000,
          used_microusd: 0,
          remaining_microusd: 10000000,
        },
        balance_microusd: 0,
        reserved_microusd: 0,
        available_microusd: 0,
        debt_microusd: 0,
      });
    if (p === "/v1/account/wallets") return json({ wallets: account.wallets });
    if (p === "/v1/account/agent-wallets")
      return json({ pause_all: false, wallets: [] });
    if (p === "/v1/account/connections") return json({ connections: [] });
    if (p === "/v1/portfolio") return json({ wallets: [] });
    if (p === "/api/tokens/search") return json({ results: [] });
    const commit = commits.find(
      (commit) => p === "/api/commits/" + commit.commit_id,
    );
    if (commit) return json(commit);
    if (p === "/v1/agent/sessions")
      return json({ sessions: [session], nextCursor: null });
    if (p === "/v1/agent/sessions/" + id) return json(session);
    if (waiting && p === "/v1/agent/chat/" + id + "/stream") {
      // A pending question keeps a subscription open even on history reads.
      // Keep that GET local and silent. Never submit the form during replay.
      subscriptions++;
      // Leave the intercepted request pending until navigation or teardown.
      // An immediate EOF would start a reconnect loop.
      return;
    }
    if (p === "/v1/agent/chat/" + id) {
      historyRequests++;
      if (!u.searchParams.get("cursor")) return json(pages[0]);
      if (u.searchParams.get("cursor") === pages[0]!.cursor)
        return json({ ...pages[0], events: [] });
    }
    blocked.add("GET " + p);
    return route.fulfill({ status: 404, json: { error: "offline replay" } });
  });
  page.on("pageerror", (err) => errors.push(err.message.slice(0, 180)));
  page.on("response", (response) => {
    if (
      response.status() === 504 &&
      new URL(response.url()).pathname.includes("/.vite/deps/")
    )
      stale = true;
  });
  await page.addInitScript(() =>
    localStorage.setItem("aomi-cookie-consent", "declined"),
  );
  let evidence;
  try {
    await page.goto("/chat/" + id, {
      waitUntil: "domcontentloaded",
      timeout: 60_000,
    });
    const trace = page.getByTestId(testIds.trace).last();
    try {
      await expect(trace).toBeVisible({ timeout: 45_000 });
    } catch (error) {
      if (!stale) throw error;
      // The first dev load can discover new Vite dependency chunks.
      errors.length = 0;
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(trace).toBeVisible();
    }
    const before = historyRequests;
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(trace).toBeVisible();
    await expect.poll(() => historyRequests).toBeGreaterThan(before);
    if (question) {
      await expect(
        page.getByRole("region", { name: question, exact: true }),
      ).toBeVisible();
      await expect(page.getByTestId(testIds.composerInput)).toBeEditable();
      await expect(
        page.getByRole("button", { name: /^(Next|Continue)$/ }),
      ).toBeVisible();
    }
    evidence = await inspectTrace(page, path, pending, question);
    expect(evidence.clicks.filter((c) => !c.firstTry)).toEqual([]);
    expect(evidence.unresolved).toEqual(0);
    if (!question) expect(evidence.rows.length).toBeGreaterThan(0);
    else expect(evidence.header).toContain("Waiting for your input");
    expect(evidence.rows.every((row) => row.visible)).toBe(true);
    expect(evidence.marks.every((mark) => mark.decoded)).toBe(true);
    expect(
      Object.values(marks).filter(
        (m) => m.status !== 200 || !m.type.startsWith("image/"),
      ),
    ).toEqual([]);
    expect([...blocked]).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    writeFileSync(
      path("state.json"),
      JSON.stringify(
        {
          case: input.case.id,
          tag: input.tag,
          source: input.which,
          portalRevision:
            process.env.AOMI_TRACE_PLAYWRIGHT_REVISION ?? "unknown",
          historySha256: createHash("sha256")
            .update(JSON.stringify(pages))
            .digest("hex"),
          baseURL,
          viewport: page.viewportSize(),
          historyRequests,
          subscriptions,
          stale,
          evidence,
          blocked: [...blocked],
          errors,
          marks,
        },
        null,
        2,
      ),
    );
    if (!evidence)
      await page.screenshot({
        path: path("diagnostic.png"),
        animations: "disabled",
        timeout: 10000,
      });
  }
});
