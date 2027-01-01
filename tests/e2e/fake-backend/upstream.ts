// The agent backend as the Portal's BFF sees it: public catalogs, account
// reads and /v1/agent/*, each request checked for the bearer the BFF signs
// with the committed development key. Agent threads are kept per account so
// one account can never read another's chat.
import { createPrivateKey, createPublicKey, verify } from "node:crypto";
import type {
  CreditBalance,
  CreditLedger,
} from "../../../packages/client/src/account/credits";
import type { AomiSignResult } from "../../../packages/client/src/account/protection";
import type { AomiRulesProposal } from "../../../packages/client/src/account/rules";
import {
  FakeOwnerTrade,
  FakeProtection,
  type FakeProtectionSeed,
} from "./protection";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { FakeAgentBackend, type FakeRequest } from "./backend";
import {
  FakeRulesError,
  FakeWalletRules,
  RULE_CATALOG,
  SOLANA,
  type FakeTrade,
} from "./rules";
import { readBody, sendFakeResponse } from "./server";
import {
  FakeWallets,
  FakeWalletsError,
  FIRST_WALLET,
  type FakeWalletsSeed,
} from "./wallets";

import { bffPrivateKey, trustedDevIssuers } from "../edge-keys";

export { bffPrivateKey };

/** The development issuers whose bearers the fake accepts: the portal BFF and the edge Worker. */
const trustedKeys = new Map(
  Object.entries(trustedDevIssuers).map(([kid, { issuer, privateKey }]) => [
    kid,
    { issuer, publicKey: createPublicKey(createPrivateKey(privateKey)) },
  ]),
);

export type Principal = {
  sub: string;
  iss?: string;
  aud?: string | string[];
  role?: string;
  scope?: string;
  resource?: string;
  auth_source?: string;
  principal_class?: string;
  client_id?: string;
  sid?: string;
  kid?: string;
};

export type UpstreamRecord = {
  method: string;
  path: string;
  query: string;
  headers: Record<string, string | string[] | undefined>;
  authorization: "verified-bff-bearer" | "absent";
  cookie: "present" | "absent";
  principal: Principal | null;
};

export type UpstreamOptions = {
  port?: number;
  /** Address the fake wallet review asks the browser to sign from. */
  transactionFrom?: string;
};

export async function startAgentUpstream(options: UpstreamOptions = {}) {
  const records: UpstreamRecord[] = [];
  const owners = new Map<string, string>();
  /** Commits by ref for `/v1/commits/:ref`, seeded with POST /__commits. One
   * with a `trade` is judged by the owner's rules each time it is read. */
  const commits = new Map<
    string,
    {
      owner: string;
      view: unknown;
      trade?: FakeTrade;
      send?: boolean;
      /** The agent wallet of an owner's own Send. */
      wallet?: string;
      /** The chain refused it for this reason: now the owner signs. */
      own?: string;
      /** What the chain will say once Aomi signed. */
      refuses?: string;
      /** What the owner's own wallet signs of it. */
      signs: FakeOwnerTrade;
    }
  >();
  /** Each account's pause all over its agent wallets. */
  const pausedAll = new Map<string, boolean>();
  /** Each account's connection settings, by connection key. */
  const settings = new Map<string, ConnectionSetting>();
  /** Each connection's ask mode per agent wallet, by account and connection key. */
  const askModes = new Map<string, { id: string; ask_mode: string }[]>();
  /** Each account's agent wallets. */
  const wallets = new Map<string, FakeWallets>();
  const walletsOf = (owner: string) => {
    let own = wallets.get(owner);
    if (!own) wallets.set(owner, (own = new FakeWallets()));
    return own;
  };
  /** Each account's rules, by wallet: its first one's by default. */
  const walletRules = new Map<string, Map<string, FakeWalletRules>>();
  let ruleBlocks = 0;
  const protections = new Map<FakeWalletRules, FakeProtection>();
  const protectionFor = (owner: string, wallet?: string) => {
    const rules = rulesFor(owner, wallet);
    let own = protections.get(rules);
    if (!own) {
      const { id } = rules.read().wallet;
      own = new FakeProtection(
        rules,
        () => walletsOf(owner).find(id).addresses,
      );
      protections.set(rules, own);
    }
    return own;
  };
  /** Why the owner signs this one, when the wallet is theirs on that chain. */
  const ownerSign = (
    owner: string,
    commit: { view: unknown; trade?: FakeTrade; send?: boolean; own?: string },
    wallet?: string,
  ) => {
    const view = commit.view as { chain_family: string; chain_ref: string };
    const chain =
      commit.trade?.chain ??
      (view.chain_family === "evm" ? `eip155:${view.chain_ref}` : SOLANA);
    const owned = protectionFor(owner, wallet).ownerOn(chain);
    if (!owned) return undefined;
    const reason =
      commit.own ??
      (commit.send
        ? "You own this wallet"
        : commit.trade &&
          rulesFor(owner, wallet)
            .judge(commit.trade)
            .reasons.find(({ needs }) => needs === "owner")?.text);
    return reason === undefined
      ? undefined
      : { signer: owned.address, name: owned.name, chain, text: reason };
  };
  const rulesFor = (owner: string, wallet: string = FIRST_WALLET.id) => {
    const own = walletRules.get(owner) ?? new Map<string, FakeWalletRules>();
    walletRules.set(owner, own);
    let rules = own.get(wallet);
    if (!rules) {
      const block = String(ruleBlocks++).padStart(4, "0");
      const { id } = walletsOf(owner).find(wallet);
      rules = new FakeWalletRules(
        {
          id,
          get name() {
            return walletsOf(owner).find(id).name;
          },
        },
        `00000000-${block}-4000-8000-`,
      );
      own.set(wallet, rules);
    }
    return rules;
  };
  /** The ask modes the owner set on `wallet`, by connection. */
  const modesOn = (owner: string, wallet: string) =>
    [...askModes].flatMap(([id, rows]) => {
      const [account, key] = id.split("\0");
      const row = rows.find((one) => one.id === wallet);
      return account === owner && row
        ? [{ key, label: key, ask_mode: row.ask_mode }]
        : [];
    });
  const agents = new Map<string, FakeAgentBackend>();
  const streams = new Set<ServerResponse>();
  const agentFor = (owner: string) => {
    let agent = agents.get(owner);
    if (!agent) {
      agent = new FakeAgentBackend({
        reply: (message) => `Controlled reply for ${message}`,
        title: (message) => message,
        scenario: (message) =>
          message === "prepare the deterministic wallet review"
            ? "tx"
            : message.startsWith("[tool]")
              ? "tool"
              : "reply",
        transactionFrom: options.transactionFrom,
        transactionText:
          "Review the simulated transfer before handing it to your wallet.",
      });
      agents.set(owner, agent);
    }
    return agent;
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? "/", "http://upstream.invalid");
    const method = request.method ?? "GET";
    const record = (principal: Principal | null) =>
      records.push(recordFor(request, url, principal));

    if (url.pathname === "/__records") return json(response, 200, { records });
    if (url.pathname === "/__reset" && method === "POST") {
      records.length = 0;
      owners.clear();
      commits.clear();
      pausedAll.clear();
      settings.clear();
      askModes.clear();
      walletRules.clear();
      ruleBlocks = 0;
      wallets.clear();
      for (const agent of agents.values()) agent.reset();
      return json(response, 204);
    }

    if (url.pathname === "/__commits" && method === "POST") {
      const seed = JSON.parse(await readBody(request)) as {
        ref: string;
        owner: string;
        view: unknown;
        trade?: FakeTrade;
        refuses?: string;
        signatures?: number;
        /** How long the owner's wallet has to sign it, in seconds. */
        lives?: number;
      };
      protectionFor(seed.owner);
      // Within the rules a trade asks nobody: it goes and is counted.
      const rules = rulesFor(seed.owner);
      const goes = seed.trade && rules.judge(seed.trade).verdict === "go";
      if (goes) {
        rules.count(seed.trade!);
        seed.view = {
          ...(seed.view as object),
          state: "confirmed",
          transaction_id: `0x${"ab".repeat(32)}`,
        };
      }
      commits.set(seed.ref, {
        owner: seed.owner,
        view: seed.view,
        trade: goes ? undefined : seed.trade,
        refuses: seed.refuses,
        signs: new FakeOwnerTrade(seed.ref, seed.signatures, seed.lives),
      });
      return json(response, 200, { state: goes ? "confirmed" : "waiting" });
    }

    // The account's agent wallets as a test wants them.
    if (url.pathname === "/__wallets" && method === "POST") {
      const { owner, ...seed } = JSON.parse(
        await readBody(request),
      ) as FakeWalletsSeed & { owner: string };
      walletsOf(owner).seed(seed);
      return json(response, 200, walletsOf(owner).list());
    }

    // The wallet's protection as a test wants it.
    if (url.pathname === "/__protection" && method === "POST") {
      const { owner, wallet, ...seed } = JSON.parse(
        await readBody(request),
      ) as FakeProtectionSeed & { owner: string; wallet?: string };
      const protection = protectionFor(owner, wallet);
      protection.seed(seed);
      return json(response, 200, protection.read());
    }

    // What the wallet's agent asks for, and the wallet's own standing.
    if (url.pathname === "/__rules" && method === "POST") {
      const seed = JSON.parse(await readBody(request)) as {
        owner: string;
        proposal?: AomiRulesProposal;
        standing?: FakeWalletRules["standing"];
      };
      const rules = rulesFor(seed.owner);
      if (seed.standing) rules.standing = seed.standing;
      return json(
        response,
        200,
        seed.proposal
          ? rules.propose(seed.proposal, { kind: "agent", name: "Claude" })
          : rules.read(),
      );
    }

    // A token's logo exists only under its release's id; any other id is 404.
    if (/^\/api\/tokens\/[a-z]+-r0{12}\/icon$/.test(url.pathname)) {
      response.writeHead(200, {
        "content-type": "image/svg+xml",
        "cache-control": "public, max-age=60",
      });
      return response.end(TOKEN_LOGO);
    }

    // Thread-less commit refs: the BFF forwards them like /api/commits, with
    // an account bearer. A stranger's ref answers 404, never 403.
    if (url.pathname.startsWith("/v1/commits/")) {
      const principal = verifyBearer(request, "aomi-backend");
      record(principal);
      if (!principal)
        return json(response, 401, { error: { code: "invalid_token" } });
      const [, , , ref = "", ...rest] = url.pathname.split("/");
      const commit = commits.get(decodeURIComponent(ref));
      if (!commit || commit.owner !== principal.sub)
        return json(response, 404, { code: "commit_not_found", status: 404 });
      const view = {
        ...(commit.view as Record<string, unknown>),
        ...(commit.trade
          ? { rules: rulesFor(principal.sub).judge(commit.trade) }
          : {}),
        ...(() => {
          const owner_sign = ownerSign(principal.sub, commit, commit.wallet);
          return owner_sign ? { owner_sign } : {};
        })(),
      } as Record<string, unknown>;
      // A portal or CLI login approves a parked commit; an OAuth connection
      // only its own, where its ask mode on the wallet is Ask in that client.
      const own = `oauth:${principal.client_id}`;
      const approver =
        principal.auth_source === "session" ||
        principal.auth_source === "cli_session" ||
        (principal.auth_source === "oauth" &&
          view.initiator === own &&
          (askModes
            .get(`${principal.sub}\0${own}`)
            ?.some(
              (row) =>
                row.id === FIRST_WALLET.id && row.ask_mode === "ask_client",
            ) ??
            false));
      if (method === "GET" && rest.length === 0)
        return json(response, 200, {
          ...view,
          // What only the owner's wallet can sign, nobody approves.
          can_approve:
            approver && view.state === "awaiting_approval" && !view.owner_sign,
        });
      if (method === "POST" && rest.join("/") === "approve") {
        const body = JSON.parse(await readBody(request)) as {
          version: number;
          review_digest: string;
        };
        if (!approver)
          return json(response, 403, {
            code: "commit_approval_forbidden",
            status: 403,
          });
        if (view.state !== "awaiting_approval")
          return json(response, 409, {
            code: "commit_not_awaiting_approval",
            status: 409,
          });
        const digest =
          (view.review as { digest?: string } | null)?.digest ?? "";
        if (body.version !== view.version || body.review_digest !== digest)
          return json(response, 409, {
            code: "commit_version_conflict",
            status: 409,
          });
        // A tap is not enough where the chain asks for the owner.
        if (view.owner_sign)
          return json(response, 409, {
            code: "commit_owner_signature_required",
            status: 409,
          });
        // The chain says no to what Aomi let through: the owner signs it.
        if (commit.refuses) {
          commit.own = commit.refuses;
          commit.refuses = undefined;
          commit.view = {
            ...(commit.view as object),
            version: (view.version as number) + 1,
            rules: {
              ...((view.rules as object) ?? {}),
              verdict: "owner",
              title: "The chain needs your signature",
              reasons: [
                {
                  kind: "shape",
                  needs: "owner",
                  text: commit.own,
                  chain: null,
                },
              ],
            },
          };
          commit.trade = undefined;
          return json(response, 200, {
            ...(commit.view as object),
            owner_sign: ownerSign(principal.sub, commit, commit.wallet),
            can_approve: false,
          });
        }
        const approved = {
          ...view,
          version: (view.version as number) + 1,
          // The owner's own Send lands at once.
          ...(commit.send
            ? { state: "confirmed", transaction_id: `0x${"cd".repeat(32)}` }
            : { state: "needs_signature" }),
          approval: {
            ...(view.approval as object),
            state: "approved",
            approved_at: Math.floor(Date.now() / 1000),
            approved_by:
              principal.auth_source === "session"
                ? "portal"
                : principal.auth_source === "cli_session"
                  ? "cli"
                  : own,
          },
        };
        commit.view = approved;
        if (commit.trade) rulesFor(principal.sub).count(commit.trade);
        commit.trade = undefined;
        return json(response, 200, { ...approved, can_approve: false });
      }
      return json(response, 404, {
        error: { code: "fixture_route_not_found" },
      });
    }

    // On-chain protection, and a trade the owner signs: everyone with the
    // wallet reads it, only the owner in the Portal prepares and submits.
    const protectionPath =
      /^\/v1\/account\/wallets\/([^/]+)\/protection(?:\/(prepare|submit))?$/.exec(
        url.pathname,
      );
    const signPath =
      /^\/v1\/account\/commits\/([^/]+)\/owner-sign(\/submit)?$/.exec(
        url.pathname,
      );
    if (protectionPath || signPath) {
      const principal = verifyBearer(request, "aomi-backend");
      record(principal);
      if (!principal)
        return json(response, 401, { error: { code: "invalid_token" } });
      const reads = method === "GET" && protectionPath && !protectionPath[2];
      if (!reads && principal.auth_source !== "session")
        return json(response, 403, { error: "owner_session_required" });
      try {
        if (protectionPath) {
          const [, wallet, step] = protectionPath;
          const protection = protectionFor(principal.sub, wallet);
          if (reads) return json(response, 200, protection.read());
          if (method !== "POST" || !step)
            return json(response, 404, { error: "not_found" });
          const body = JSON.parse(await readBody(request));
          return json(
            response,
            200,
            step === "prepare"
              ? protection.prepare(body)
              : await protection.submit(body),
          );
        }
        const [, ref, answers] = signPath!;
        const commit = commits.get(ref!);
        if (!commit || commit.owner !== principal.sub)
          return json(response, 404, { code: "commit_not_found", status: 404 });
        const view = commit.view as Record<string, unknown>;
        const { version, result } = JSON.parse(await readBody(request)) as {
          version: number;
          result?: AomiSignResult;
        };
        const now = view.version as number;
        const sign = ownerSign(principal.sub, commit, commit.wallet);
        if (!answers) {
          if (!sign || view.state !== "awaiting_approval")
            return json(response, 409, {
              error: "commit_not_awaiting_approval",
            });
          const next = commit.signs.prepare(sign, version, now);
          commit.view = { ...view, version: now + 1 };
          return json(response, 200, next);
        }
        const next = await commit.signs.submit(version, now, result!);
        if (next !== "sent")
          return json(
            response,
            200,
            next ?? { ...view, owner_sign: sign, can_approve: false },
          );
        // The same answer once more signs nothing new.
        if (view.state !== "awaiting_approval")
          return json(response, 200, view);
        const { approval, ...rest } = view;
        commit.view = {
          ...rest,
          version: now + 1,
          state: "confirmed",
          transaction_id: `0x${"ef".repeat(32)}`,
          approval: {
            ...(approval as object),
            state: "approved",
            approved_at: Math.floor(Date.now() / 1000),
            approved_by: "portal",
          },
        };
        if (commit.trade) rulesFor(principal.sub).count(commit.trade);
        commit.trade = commit.own = commit.send = undefined;
        return json(response, 200, commit.view);
      } catch (error) {
        if (error instanceof FakeWalletsError)
          return json(response, 404, { error: "wallet_not_found" });
        if (error instanceof FakeRulesError)
          return json(response, error.status, { error: error.code });
        throw error;
      }
    }

    // The agent wallet's rules: the owner's own session, the Portal or a CLI
    // with the owner's key, saves and answers; a connection proposes, and what
    // lets it do more waits for the owner.
    const rulesPath = /^\/v1\/account\/wallets\/([^/]+)\/rules(\/\w+)?$/.exec(
      url.pathname,
    );
    const changePath = /^\/v1\/account\/rule-changes\/([^/]+)$/.exec(
      url.pathname,
    );
    if (
      rulesPath ||
      changePath ||
      url.pathname === "/v1/account/rules/catalog"
    ) {
      const principal = verifyBearer(request, "aomi-backend");
      record(principal);
      if (!principal)
        return json(response, 401, { error: { code: "invalid_token" } });
      const own =
        principal.auth_source === "session" ||
        principal.auth_source === "cli_session";
      const refused =
        principal.principal_class === "guest"
          ? "guest_account"
          : own
            ? null
            : "scope_denied";
      const by = own
        ? ({ kind: "owner", name: "You" } as const)
        : ({ kind: "agent", name: principal.client_id ?? "Agent" } as const);
      const body = async () => JSON.parse((await readBody(request)) || "{}");
      try {
        if (rulesPath) {
          const [, wallet, step = ""] = rulesPath;
          const rules = rulesFor(principal.sub, wallet);
          if (method === "GET" && !step)
            return json(response, 200, rules.read());
          if (method === "GET" && step === "/changes")
            return json(
              response,
              200,
              rules.changes(url.searchParams.get("before") ?? undefined),
            );
          if (method === "POST" && step === "/preview")
            return json(response, 200, rules.preview(await body()));
          if (method === "POST" && (!step || step === "/propose")) {
            if (rules.standing === "archived")
              return json(response, 409, { error: "wallet_archived" });
            if (!step && refused)
              return json(response, 403, { error: refused });
            return json(
              response,
              200,
              step
                ? rules.propose(await body(), by)
                : rules.save(await body(), by),
            );
          }
        } else if (changePath) {
          // A stranger's change answers 404, never 403.
          const rules = [
            ...(walletRules.get(principal.sub)?.values() ?? []),
          ].find((one) => one.change(changePath[1]!));
          const change = rules?.change(changePath[1]!);
          if (!rules || !change)
            return json(response, 404, { error: "rule_change_not_found" });
          if (method === "GET") return json(response, 200, change);
          if (refused) return json(response, 403, { error: refused });
          const { answer } = await body();
          return json(response, 200, rules.answer(change.id, answer));
        } else return json(response, 200, RULE_CATALOG);
      } catch (error) {
        if (error instanceof FakeWalletsError)
          return json(response, 404, { error: "wallet_not_found" });
        if (error instanceof FakeRulesError)
          return json(response, error.status, { error: error.code });
        throw error;
      }
      return json(response, 404, { error: "not_found" });
    }

    // The account's wallet list: one EVM agent wallet ("Trading") until it
    // makes more; pause-all and each connection's label and wallet ask modes.
    if (
      url.pathname.startsWith("/v1/account/wallets") ||
      url.pathname.startsWith("/v1/account/agent-wallets") ||
      url.pathname === "/v1/account/pause-all" ||
      url.pathname.startsWith("/v1/account/connection-settings/") ||
      /^\/v1\/account\/connections\/[^/]+\/wallets$/.test(url.pathname)
    ) {
      const principal = verifyBearer(request, "aomi-backend");
      record(principal);
      if (!principal)
        return json(response, 401, { error: { code: "invalid_token" } });
      const own = walletsOf(principal.sub);
      if (method === "GET" && url.pathname === "/v1/account/wallets")
        return json(response, 200, { wallets: own.entries() });
      if (method === "GET" && url.pathname === "/v1/account/agent-wallets") {
        const list = own.list();
        return json(response, 200, {
          ...list,
          pause_all: pausedAll.get(principal.sub) ?? false,
          wallets: list.wallets.map((wallet) => ({
            ...wallet,
            connections: modesOn(principal.sub, wallet.id),
          })),
        });
      }
      // The backend's require_portal_session for writes.
      // True once it has answered 403: `json` returns nothing to test.
      const portalOnly = () => {
        if (principal.auth_source === "session") return false;
        json(response, 403, { error: "portal_session_required" });
        return true;
      };
      if (method === "PUT" && url.pathname === "/v1/account/pause-all") {
        if (portalOnly()) return;
        const { paused } = JSON.parse(await readBody(request)) as {
          paused: boolean;
        };
        pausedAll.set(principal.sub, paused);
        return json(response, 200, { pause_all: paused });
      }
      if (
        method === "PUT" &&
        url.pathname.startsWith("/v1/account/connection-settings/")
      ) {
        if (portalOnly()) return;
        const key = decodeURIComponent(url.pathname.split("/").pop()!);
        const id = `${principal.sub}\0${key}`;
        const update = JSON.parse(await readBody(request)) as Partial<
          Omit<ConnectionSetting, "key">
        >;
        const next = {
          ...(settings.get(id) ?? { key, label: null, last_used_at: null }),
          ...update,
        };
        settings.set(id, next);
        return json(response, 200, next);
      }
      if (method === "PUT" && url.pathname.endsWith("/wallets")) {
        if (portalOnly()) return;
        const key = decodeURIComponent(url.pathname.split("/").at(-2)!);
        const update = JSON.parse(await readBody(request)) as {
          wallets: { id: string; ask_mode: string }[];
        };
        askModes.set(`${principal.sub}\0${key}`, update.wallets);
        return json(response, 200, update);
      }
      const path =
        /^\/v1\/account\/agent-wallets(?:\/([^/]+)(?:\/(balances|withdraw))?)?$/.exec(
          url.pathname,
        );
      if (path) {
        const [, id, step] = path;
        try {
          if (method === "GET" && id && step === "balances")
            return json(
              response,
              200,
              own.balances(
                id,
                url.searchParams.get("family") === "svm" ? "svm" : "evm",
              ),
            );
          if (method === "GET") throw new FakeWalletsError(404, "not_found");
          // The owner's session makes one; an agent client may too.
          if (step && portalOnly()) return;
          const body = JSON.parse((await readBody(request)) || "{}");
          if (method === "POST" && !id)
            return json(response, 200, own.create(body));
          if (method === "POST" && id && step === "withdraw") {
            const ref = crypto.randomUUID();
            commits.set(ref, {
              signs: new FakeOwnerTrade(ref),
              owner: principal.sub,
              view: own.withdraw(id, body, ref),
              send: true,
              wallet: id,
            });
            const prepaid =
              body.chain_id === 1 &&
              body.assets.some(
                ({ token, amount }: { token: string; amount: string }) =>
                  token === "native" && amount === "max",
              );
            return json(response, 200, {
              ref,
              stays: prepaid
                ? {
                    amount: "0.0014",
                    text: "Up to 0.0014 ETH stays as prepaid network fee for this wallet's next trades on Ethereum",
                  }
                : null,
            });
          }
          if (method === "PATCH" && id && !step) {
            if (
              (body.paused !== undefined || body.archived === false) &&
              portalOnly()
            )
              return;
            const wallet = own.update(id, body);
            rulesFor(principal.sub, id).standing = wallet.archived_at
              ? "archived"
              : wallet.paused
                ? "paused"
                : "active";
            return json(response, 200, wallet);
          }
        } catch (error) {
          if (error instanceof FakeWalletsError)
            return json(response, error.status, { error: error.code });
          throw error;
        }
      }
      return json(response, 404, { error: "wallet_not_found" });
    }

    if (url.pathname.startsWith("/api/")) {
      const accountRoute = accountResponse(method, url.pathname);
      if (!accountRoute) {
        record(null);
        const catalog = catalogResponse(url.pathname);
        return catalog
          ? json(response, 200, catalog)
          : json(response, 404, { error: "fixture_route_not_found" });
      }
      const principal = verifyBearer(request, "aomi-backend");
      record(principal);
      if (!principal)
        return json(response, 401, { error: { code: "invalid_token" } });
      return json(response, 200, accountBody(accountRoute, principal));
    }

    if (
      method === "GET" &&
      (url.pathname === "/v1/account/credits" ||
        url.pathname === "/v1/account/credits/ledger" ||
        url.pathname === "/v1/account/statement")
    ) {
      const principal = verifyBearer(request, "aomi-payment");
      record(principal);
      const scope = url.pathname.startsWith("/v1/account/credits")
        ? "account:credits:read"
        : "account:usage:read";
      if (!principal || !principal.scope?.split(" ").includes(scope))
        return json(response, 401, { error: { code: "invalid_token" } });
      return json(
        response,
        200,
        url.pathname.endsWith("/ledger")
          ? creditLedger
          : url.pathname.endsWith("/credits")
            ? credits
            : statement,
      );
    }

    const principal = verifyBearer(request, "aomi-api-server");
    record(principal);
    if (!principal)
      return json(response, 401, { error: { code: "invalid_token" } });

    if (url.pathname === "/v1/mcp" && method === "POST") {
      const call = JSON.parse(await readBody(request));
      if (
        principal.auth_source !== "oauth" ||
        !principal.scope?.split(" ").includes("aomi:read")
      )
        return json(response, 403, { error: "insufficient_scope" });
      if (call.method !== "tools/call" || call.params?.name !== "aomi_wallet")
        return json(response, 400, { error: "unexpected_tool" });
      return json(response, 200, {
        jsonrpc: "2.0",
        id: call.id,
        result: { content: [{ type: "text", text: "Wallets loaded" }] },
      });
    }

    if (url.pathname === "/v1/agent/error-fixture") {
      response.setHeader("retry-after", "7");
      response.setHeader("x-request-id", "fixture-error-request");
      return json(response, 429, { error: { code: "fixture_limited" } });
    }
    if (!url.pathname.startsWith("/v1/agent/"))
      return json(response, 404, {
        error: { code: "fixture_route_not_found" },
      });

    const agent = agentFor(principal.sub);
    const text = await readBody(request);
    const body = text ? JSON.parse(text) : undefined;
    const sessionId =
      url.pathname === "/v1/agent/chat" && method === "POST"
        ? body?.sessionId
        : decodeURIComponent(
            /^\/v1\/agent\/(?:chat|sessions)\/([^/]+)/.exec(
              url.pathname,
            )?.[1] ?? "",
          ) || undefined;
    if (
      sessionId &&
      owners.has(sessionId) &&
      owners.get(sessionId) !== principal.sub
    )
      return json(response, 404, { error: { code: "session_not_found" } });
    if (method === "POST" && url.pathname === "/v1/agent/chat") {
      if (typeof sessionId !== "string" || typeof body?.message !== "string")
        return json(response, 400, { error: { code: "invalid_request" } });
      owners.set(sessionId, principal.sub);
    } else if (sessionId && !agent.hasSession(sessionId)) {
      return json(response, 404, { error: { code: "session_not_found" } });
    }
    const fakeRequest: FakeRequest = {
      method,
      url,
      headers: flatHeaders(request),
      body,
    };
    sendFakeResponse(agent, await agent.handle(fakeRequest), response, streams);
  };

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      console.error("fake upstream error:", error);
      if (!response.headersSent)
        json(response, 500, { error: { code: "fixture_failure" } });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Fake upstream has no port");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    async close() {
      for (const stream of streams) stream.end();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

const TOKEN_LOGO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill-rule="evenodd" d="M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22Zm0 6a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z"/></svg>';

type ConnectionSetting = {
  key: string;
  label: string | null;
  last_used_at: number | null;
};

type AccountRoute = "account" | "model-keys";

function accountResponse(method: string, path: string): AccountRoute | null {
  if (method !== "GET") return null;
  if (path === "/api/account") return "account";
  if (path === "/api/account/model-keys") return "model-keys";
  return null;
}

function accountBody(route: AccountRoute, principal: Principal) {
  if (route === "model-keys") return { keys: [] };
  const now = Math.floor(Date.now() / 1000);
  return {
    user: {
      user_id: principal.sub,
      username: null,
      agents: [],
      tier: "free",
      verified_email: null,
      status: "active",
      last_seen_at: now,
      created_at: now,
      updated_at: now,
    },
    auth_providers: [],
    user_accounts: [],
    signing_policies: [],
    delegated_accounts: [],
    operating_accounts: [],
    onchain_policy_bindings: [],
  };
}

function catalogResponse(path: string): unknown {
  if (path.endsWith("/models")) return ["fixture-model"];
  if (path === "/api/thread/catalog") return { packages: [] };
  if (path === "/api/catalog/packages") return { packages: [] };
  if (path === "/api/resource/skills") return { skills: [] };
  return undefined;
}

const statement = {
  entries: [
    {
      usage_event_id: "fixture-usage-1",
      execution_id: "fixture-operation-1",
      agent_id: null,
      provider: "openai",
      model: "fixture-model",
      input_tokens: 1200,
      output_tokens: 300,
      funding: { kind: "platform", agent_id: null },
      gross: 125_000,
      included: 100_000,
      credits: 25_000,
      details: {},
      occurred_at: 1_700_000_000,
    },
  ],
  next_cursor: null,
};

const creditLedger: CreditLedger = {
  next_before_id: null,
  entries: [
    {
      id: 1,
      amount_microusd: 25_000_000,
      entry_kind: "purchase",
      created_at: Date.parse("2026-09-15T12:00:00.000Z") / 1000,
      payment_method: "card",
      payment_provider: "stripe",
    },
  ],
};

const credits: CreditBalance = {
  period_utc_month: "2026-09",
  included: {
    limit_microusd: 10_000_000,
    used_microusd: 1_250_000,
    remaining_microusd: 8_750_000,
  },
  balance_microusd: 25_000_000,
  reserved_microusd: 0,
  available_microusd: 25_000_000,
  debt_microusd: 0,
};

/** EdDSA bearer issued for a user by a trusted development issuer, or null. */
function verifyBearer(
  request: IncomingMessage,
  audience: string,
): Principal | null {
  const token = /^Bearer\s+(.+)$/i.exec(
    request.headers.authorization ?? "",
  )?.[1];
  const [header, payload, signature] = token?.split(".") ?? [];
  if (!header || !payload || !signature) return null;
  const protectedHeader = decode(header);
  const trusted = trustedKeys.get(protectedHeader.kid);
  if (!trusted) return null;
  const signed = verify(
    null,
    Buffer.from(`${header}.${payload}`),
    trusted.publicKey,
    Buffer.from(signature, "base64url"),
  );
  if (!signed) return null;
  const claims = decode(payload);
  const audiences = [claims.aud].flat();
  if (
    protectedHeader.alg !== "EdDSA" ||
    claims.iss !== trusted.issuer ||
    !audiences.includes(audience) ||
    claims.role !== "user" ||
    typeof claims.sub !== "string" ||
    (typeof claims.exp === "number" && claims.exp * 1000 < Date.now())
  )
    return null;
  return {
    sub: claims.sub,
    iss: claims.iss,
    aud: claims.aud,
    role: claims.role,
    scope: claims.scope,
    resource: claims.resource,
    auth_source: claims.auth_source,
    client_id: claims.client_id,
    principal_class: claims.principal_class,
    sid: claims.sid,
    kid: protectedHeader.kid,
  };
}

function decode(part: string): Record<string, any> {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

function recordFor(
  request: IncomingMessage,
  url: URL,
  principal: Principal | null,
): UpstreamRecord {
  return {
    method: request.method ?? "GET",
    path: url.pathname,
    query: url.search,
    headers: Object.fromEntries(
      Object.entries(request.headers)
        .filter(([name]) => name !== "authorization" && name !== "cookie")
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
    authorization: request.headers.authorization
      ? "verified-bff-bearer"
      : "absent",
    cookie: request.headers.cookie ? "present" : "absent",
    principal,
  };
}

function flatHeaders(request: IncomingMessage) {
  return Object.fromEntries(
    Object.entries(request.headers).map(([name, value]) => [
      name,
      Array.isArray(value) ? value.join(",") : value,
    ]),
  );
}

function json(response: ServerResponse, status: number, body?: unknown) {
  response.statusCode = status;
  if (body === undefined) return void response.end();
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(body));
}
