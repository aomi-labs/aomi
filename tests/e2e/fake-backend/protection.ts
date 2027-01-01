// An agent wallet's on-chain protection as the server keeps it: which chains
// check its rules, which signatures that takes, and what the owner signs. It
// verifies every signature against the message it made, so a client that
// changes a message, or signs with another wallet, is refused here too.
import { createRequire } from "node:module";
import { verifyTypedData } from "viem";
import type {
  AomiProtection,
  AomiProtectionChain,
  AomiProtectionOwner,
  AomiProtectionOwners,
  AomiProtectionPlan,
  AomiProtectionPlanLine,
  AomiProtectionPrepare,
  AomiProtectionStep,
  AomiProtectionStepLine,
  AomiProtectionSubmit,
  AomiSignPayload,
  AomiSignResult,
  AomiToSignNow,
} from "../../../packages/client/src/account/protection";
import type {
  AomiRuleLimitDraft,
  AomiRuleSignature,
  AomiRulesDraft,
} from "../../../packages/client/src/account/rules";
import { tokenChainLabel } from "../../../packages/client/src/package-chains";
import { addressKey } from "../../../packages/client/src/trace/portfolio";
import {
  ARBITRUM,
  BASE,
  chainName,
  ETHEREUM,
  FakeRulesError,
  nameOf,
  PERS,
  RULE_CATALOG,
  SOLANA,
  symbolOf,
  type FakeWalletRules,
} from "./rules";

const clientRequire = createRequire(
  createRequire(import.meta.url).resolve(
    "../../../packages/client/package.json",
  ),
);
const {
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} = clientRequire(
  "@solana/web3.js",
) as typeof import("../../../packages/client/node_modules/@solana/web3.js");
const nacl = clientRequire("tweetnacl") as {
  sign: {
    detached: {
      verify(message: Uint8Array, sig: Uint8Array, key: Uint8Array): boolean;
    };
  };
};
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

/** A transaction that only says `text`, for `signer` to pay and sign. */
function memoTransaction(signer: string, text: string): string {
  const payerKey = new PublicKey(signer);
  const message = new TransactionMessage({
    payerKey,
    recentBlockhash: PublicKey.default.toBase58(),
    instructions: [
      new TransactionInstruction({
        keys: [{ pubkey: payerKey, isSigner: true, isWritable: true }],
        programId: new PublicKey(MEMO),
        data: Buffer.from(text.slice(0, 600)),
      }),
    ],
  }).compileToV0Message();
  return Buffer.from(new VersionedTransaction(message).serialize()).toString(
    "base64",
  );
}

type Rules = AomiRulesDraft["rules"];
type Part = "spending" | "apps";
const PARTS: Part[] = ["spending", "apps"];
/** What one chain holds: the limits it checks, and what runs there. */
type OnChain = Record<Part, string>;
type Chain = {
  owner: AomiProtectionOwner | null;
  held: OnChain | null;
  /** What the chain spent of each token, against its own limit. */
  used: Map<string, number>;
  readAt: number;
};
type Action = Exclude<AomiProtectionPrepare["action"], { kind: "continue" }>;
type Step = AomiProtectionStep & { signature?: string; wants?: OnChain };
type Plan = Omit<AomiProtectionPlan, "steps" | "next"> & {
  steps: Step[];
  action: Action;
  validUntil: number;
};

/** What `POST /__protection` sets up. */
export type FakeProtectionSeed = {
  /** On these chains, signed and read back. */
  on?: { chains: string[]; owners: Record<string, AomiProtectionOwner> };
  /** Chains besides the first four. */
  more?: string[];
  /** How long a signed chain takes to be read back. */
  waitMs?: number;
  /** How long one signature may take, in seconds. */
  validFor?: number;
  /** Chains that can't be read now. */
  unread?: string[];
  /** What a chain counted beyond Aomi's own trades. */
  counted?: { chain: string; token: string; amount: number }[];
};

const seconds = () => Math.floor(Date.now() / 1000);
const refuse = (status: number, code: string): never => {
  throw new FakeRulesError(status, code);
};
const familyOf = (chain: string) =>
  chain.startsWith("eip155:") ? "evm" : "solana";
const names = (chains: string[]) => {
  const all = chains.map(tokenChainLabel);
  return all.length < 2
    ? (all[0] ?? "")
    : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
};
const everywhereOn = (rules: Rules, chain: string) =>
  rules.everywhere.filter(({ token }) =>
    RULE_CATALOG.tokens.find(({ id }) => id === token)?.chains.includes(chain),
  );
const runsOn = (rows: Rules["apps"], chain: string) =>
  rows.filter(
    ({ access, chains }) => access === "run" && chains.includes(chain),
  );
const protectable = (who: string, chain: string) =>
  RULE_CATALOG.apps.find(({ id }) => id === who)?.protectable.includes(chain) ??
  false;
const appsOn = (rules: Rules, chain: string) =>
  runsOn(rules.apps, chain).filter(({ who }) => protectable(who, chain));
/** Limits the message counts by itself: no single trades. */
const counted = (limits: AomiRuleLimitDraft[]) =>
  limits.filter(({ per }) => per !== "transaction");
const amount = ({ amount, token, per }: AomiRuleLimitDraft) =>
  `${amount} ${symbolOf(token)} ${PERS[per]}`;

/** What `chain` would hold for these rules. */
const wants = (rules: Rules, chain: string): OnChain => ({
  spending: JSON.stringify([
    counted(everywhereOn(rules, chain)).map(({ token, amount, per }) => [
      token,
      amount,
      per,
    ]),
    runsOn(rules.addresses, chain).map(({ who, limits }) => [
      addressKey(who),
      counted(limits).map(({ token, amount, per }) => [token, amount, per]),
    ]),
  ]),
  apps: JSON.stringify(appsOn(rules, chain).map(({ who }) => who)),
});
type Spending = [
  [string, string, string][],
  [string, [string, string, string][]][],
];
const spendingOf = (held: OnChain) => JSON.parse(held.spending) as Spending;
const appsOf = (held: OnChain) => JSON.parse(held.apps) as string[];

const appWalletOn = (chain: string) =>
  `0x1a2b${chain.split(":")[1]!.padStart(36, "0")}`;
const USDC: Record<string, string> = {
  [BASE]: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  [ARBITRUM]: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
};
const SWIG_ACCOUNT = "9B5XszUGdMaxCZ7uSQhPzdks5ZQSmWxrmzCSvtJ6Ns6g";

export class FakeProtection {
  private readonly chains = new Map<string, Chain>();
  private order = [BASE, ARBITRUM, SOLANA, ETHEREUM];
  private plan: Plan | null = null;
  private readonly arrives = new Map<string, number>();
  private unread: string[] = [];
  private waitMs = 1_500;
  private validFor = 600;
  private plans = 0;

  constructor(
    private readonly rules: FakeWalletRules,
    private readonly addresses: () => { family: string; address: string }[],
  ) {
    rules.protection = this;
  }

  seed({
    on,
    more,
    waitMs,
    validFor,
    unread,
    counted = [],
  }: FakeProtectionSeed) {
    if (more) this.order = [...new Set([...this.order, ...more])];
    this.waitMs = waitMs ?? this.waitMs;
    this.validFor = validFor ?? this.validFor;
    this.unread = unread ?? this.unread;
    for (const chain of on?.chains ?? [])
      this.chains.set(chain, {
        owner: on!.owners[familyOf(chain)] ?? null,
        held: wants(this.rules.now, chain),
        used: new Map(),
        readAt: seconds(),
      });
    for (const { chain, token, amount } of counted)
      this.count(chain, token, amount);
  }

  /** The chains this wallet is on: the ones of its own addresses. */
  private get mine() {
    const families = this.addresses().map(({ family }) =>
      family === "svm" ? "solana" : family,
    );
    return this.order.filter((chain) => families.includes(familyOf(chain)));
  }
  private on(chain: string) {
    this.settle();
    return this.chains.get(chain)?.owner ? this.chains.get(chain) : undefined;
  }
  private get protectedChains() {
    return this.mine.filter((chain) => this.on(chain));
  }

  /** Whether `chain` checks this wallet, and who owns it there. */
  /** Protected, and not to be read right now. */
  get silent(): string[] {
    return this.unread.filter((chain) => this.on(chain));
  }

  ownerOn(chain: string): AomiProtectionOwner | null {
    return this.on(chain)?.owner ?? null;
  }

  /** The protected chains of `among` that hold what the rules say, and those
   * that will once the owner signed. Nothing is said of any other chain, or of
   * one that can't be read. */
  cover(
    among: string[],
    says: (held: OnChain, chain: string) => boolean,
  ): { on_chain: string[]; waiting: string[] } {
    this.settle();
    const on_chain: string[] = [];
    const waiting: string[] = [];
    for (const chain of among) {
      const live = this.on(chain);
      if (!live || this.unread.includes(chain)) continue;
      if (live.held && says(live.held, chain)) on_chain.push(chain);
      else waiting.push(chain);
    }
    return { on_chain, waiting };
  }

  limitHeld(held: OnChain, limit: AomiRuleLimitDraft) {
    return spendingOf(held)[0].some(
      ([token, amount, per]) =>
        token === limit.token && amount === limit.amount && per === limit.per,
    );
  }
  addressHeld(held: OnChain, who: string, limit?: AomiRuleLimitDraft) {
    const row = spendingOf(held)[1].find(([key]) => key === addressKey(who));
    return (
      row !== undefined &&
      (!limit ||
        row[1].some(
          ([token, amount, per]) =>
            token === limit.token &&
            amount === limit.amount &&
            per === limit.per,
        ))
    );
  }
  appHeld = (held: OnChain, who: string) => appsOf(held).includes(who);
  protectable = protectable;
  get all() {
    return this.mine;
  }

  /** What `chain` itself says of a trade: null without protection there. */
  weigh(
    chain: string,
    who: { app: string } | { address: string },
    token: string,
  ) {
    const live = this.on(chain);
    if (!live?.held) return null;
    const limit = spendingOf(live.held)[0].find(([id]) => id === token);
    return {
      runs:
        "app" in who
          ? this.appHeld(live.held, who.app)
          : this.addressHeld(live.held, who.address),
      limit: limit && {
        amount: limit[1],
        per: limit[2] as AomiRuleLimitDraft["per"],
        used: live.used.get(token) ?? 0,
      },
    };
  }
  /** What each of `among` counted itself for `limit`, of the amount it holds.
   * One that holds none of it is left out, never a zero. */
  perChain(among: string[], limit: AomiRuleLimitDraft) {
    return among.flatMap((chain) => {
      const live = this.on(chain);
      const held =
        live?.held &&
        spendingOf(live.held)[0].find(
          ([token, , per]) => token === limit.token && per === limit.per,
        );
      if (!live || !held) return [];
      const used = live.used.get(limit.token) ?? 0;
      return {
        chain,
        used: String(used),
        left: String(Math.max(0, Number(held[1]) - used)),
        read_at: live.readAt,
      };
    });
  }
  count(chain: string, token: string, amount: number) {
    const live = this.on(chain);
    if (live) live.used.set(token, (live.used.get(token) ?? 0) + amount);
  }

  read(): AomiProtection {
    this.settle();
    const on = this.protectedChains;
    const evm = on.find((chain) => familyOf(chain) === "evm");
    const solana = on.find((chain) => familyOf(chain) === "solana");
    const plan = this.plan;
    const late = plan
      ? [
          ...new Set(
            plan.steps
              .filter(({ state }) => state !== "active")
              .map(({ chain }) => chain),
          ),
        ]
      : [];
    return {
      wallet: this.rules.read().wallet,
      revision: this.rules.read().revision,
      text: late.length
        ? `Sign on ${names(late)}`
        : on.length
          ? `Protected by on-chain rules on ${names(on)}`
          : "Off",
      owners: {
        evm: evm ? this.ownerOn(evm) : null,
        solana: solana ? this.ownerOn(solana) : null,
      },
      chains: this.mine.map((chain): AomiProtectionChain => {
        const steps = plan?.steps.filter((step) => step.chain === chain) ?? [];
        const open = steps.filter(({ state }) => state !== "active");
        const live = Boolean(this.on(chain));
        const sent = open.length > 0 && open.every((s) => s.state === "sent");
        const unread = this.unread.includes(chain);
        const state = sent
          ? "changing"
          : unread
            ? "unread"
            : live
              ? "on"
              : open.length && plan!.action.kind === "on"
                ? "waiting"
                : "off";
        const offered = chain !== ETHEREUM;
        return {
          chain,
          state,
          text: {
            changing: `${chainName(chain)} is changing`,
            unread: `Can't check ${chainName(chain)} right now`,
            on: `Protected on ${chainName(chain)}`,
            waiting: `Waiting for ${chainName(chain)}`,
            off: `Off on ${chainName(chain)}`,
          }[state],
          offered,
          why_not: offered ? null : "Not offered on Ethereum yet",
          read_at: this.chains.get(chain)?.readAt ?? null,
          // Saved rules the chain does not have yet are asked for too, with no
          // plan made for them.
          parts:
            live && !steps.length
              ? this.stale(this.rules.now, chain).map((part) => ({
                  part: familyOf(chain) === "solana" ? "roles" : part,
                  state: "asked",
                  text: `Sign ${chainName(chain)}`,
                }))
              : steps
                  .filter(({ part }) => part !== "owner" && part !== "end")
                  .map(({ part, state, text }) => ({
                    part: part as "spending" | "apps" | "roles",
                    state: state === "todo" ? "asked" : state,
                    text,
                  })),
        };
      }),
      open: plan ? this.shown(plan) : null,
      recovery: this.recovery(),
    };
  }

  /** Each address once per app wallet it has, as the server's file. */
  private recovery(): AomiProtection["recovery"] {
    const on = this.protectedChains.filter((one) => familyOf(one) === "evm");
    return {
      wallets: this.addresses().flatMap<
        AomiProtection["recovery"]["wallets"][number]
      >(({ family, address }) => {
        if (family !== "evm") return [{ swig: SWIG_ACCOUNT }];
        return on.length
          ? on.map((chain) => ({ address, app_wallet: appWalletOn(chain) }))
          : [{ address }];
      }),
      tokens: on.flatMap((chain) =>
        everywhereOn(this.rules.now, chain).some(
          ({ token }) => token === "usdc",
        ) && USDC[chain]
          ? { chain: Number(chain.split(":")[1]), address: USDC[chain] }
          : [],
      ),
    };
  }

  prepare({ revision, preview, action }: AomiProtectionPrepare) {
    this.settle();
    if (this.rules.standing === "archived") refuse(409, "wallet_archived");
    if (revision !== this.rules.read().revision) refuse(409, "rules_changed");
    if (action.kind === "continue") {
      const open = this.plan ?? refuse(404, "protection_plan_not_found");
      // What was signed stays; the rest is made again for today's rules.
      const fresh = this.make(open.action);
      open.steps = open.steps.map((step) => {
        if (step.state !== "todo" && step.state !== "rejected") return step;
        const same = fresh.steps.find(
          ({ chain, part }) => chain === step.chain && part === step.part,
        );
        return { ...(same ?? step), id: step.id, state: "todo", error: null };
      });
      open.revision = revision;
      open.validUntil = seconds() + this.validFor;
      return this.shown(open);
    }
    const plan = this.make(action);
    if (preview) return this.shown({ ...plan, id: null });
    this.plan = plan.steps.length ? plan : null;
    return this.shown(plan);
  }

  async submit({ plan: id, step: stepId, result }: AomiProtectionSubmit) {
    this.settle();
    const plan = this.plan;
    if (!plan || plan.id !== id)
      return refuse(
        409,
        this.plan ? "protection_plan_replaced" : "protection_plan_not_found",
      );
    const step =
      plan.steps.find((one) => one.id === stepId) ??
      refuse(404, "protection_plan_not_found");
    if (result.kind === "rejected") {
      if (step.state === "todo") {
        step.state = "rejected";
        step.error = { code: "rejected", text: "Rejected in the wallet" };
      }
      return this.shown(plan);
    }
    const signature =
      result.kind === "signature"
        ? result.signature
        : result.transaction_base64;
    if (step.signature) {
      if (step.signature !== signature) refuse(409, "protection_step_signed");
      return this.shown(plan);
    }
    if (plan.validUntil <= seconds()) refuse(409, "protection_expired");
    if (!(await signed(this.payload(step, plan), step.signer, result)))
      refuse(422, "protection_signature_invalid");
    step.signature = signature;
    step.state = "signed";
    step.error = null;
    this.send(plan, step.chain);
    return this.shown(plan);
  }

  /** The signatures a rule change needs on chain. */
  sign(next: Rules): AomiRuleSignature[] {
    return this.protectedChains.flatMap((chain) =>
      this.stale(next, chain).map((part) => ({
        chain,
        part: familyOf(chain) === "solana" ? ("roles" as const) : part,
        text: `Sign ${chainName(chain)}`,
      })),
    );
  }

  private stale(rules: Rules, chain: string): Part[] {
    const held = this.on(chain)?.held;
    const want = wants(rules, chain);
    const parts = PARTS.filter((part) => held?.[part] !== want[part]);
    return familyOf(chain) === "solana" ? parts.slice(0, 1) : parts;
  }

  /** A chain goes out once everything it needs is signed. */
  private send(plan: Plan, chain: string) {
    const steps = plan.steps.filter((step) => step.chain === chain);
    if (steps.some(({ signature }) => !signature)) return;
    for (const step of steps) step.state = "sent";
    this.arrives.set(chain, Date.now() + this.waitMs);
  }

  /** What went out and was read back since. */
  private settle() {
    for (const [chain, at] of this.arrives) {
      if (at > Date.now() || !this.plan) continue;
      this.arrives.delete(chain);
      const steps = this.plan.steps.filter((step) => step.chain === chain);
      for (const step of steps) step.state = "active";
      const { action } = this.plan;
      const live = this.chains.get(chain);
      const want = steps.find(({ wants }) => wants)?.wants ?? null;
      const owner =
        action.kind === "off"
          ? null
          : action.kind === "rules"
            ? (live?.owner ?? null)
            : this.ownerFor(action.owners, chain);
      this.chains.set(chain, {
        owner,
        held: owner ? (want ?? live?.held ?? null) : null,
        used: live?.used ?? new Map(),
        readAt: seconds(),
      });
    }
    if (this.plan?.steps.every(({ state }) => state === "active")) {
      const { action, steps } = this.plan;
      const place = names([...new Set(steps.map(({ chain }) => chain))]);
      this.plan = null;
      if (action.kind === "owner")
        this.rules.tell("Owner", place, "Another wallet");
      else if (action.kind !== "rules")
        this.rules.tell(
          "On-chain protection",
          place,
          action.kind === "on" ? "On" : "Off",
        );
    }
  }

  private ownerFor(owners: AomiProtectionOwners, chain: string) {
    const address = owners[familyOf(chain)];
    if (!address) return refuse(422, "protection_owner_invalid");
    if (
      this.addresses().some(
        (own) => own.address.toLowerCase() === address.toLowerCase(),
      )
    )
      refuse(422, "protection_owner_invalid");
    return {
      address,
      name: familyOf(chain) === "evm" ? "Rabby" : "Phantom",
    };
  }

  private make(action: Action): Plan {
    const rules = this.rules.now;
    const steps: Step[] = [];
    const add = (
      chain: string,
      part: Step["part"],
      signer: string,
      title: string,
      lines: AomiProtectionStepLine[],
      want?: OnChain,
    ) =>
      steps.push({
        id: `step-${steps.length + 1}`,
        chain,
        part,
        title,
        text: lines[0] ? `${lines[0].title}: ${lines[0].text}` : title,
        lines,
        state: "todo",
        signer,
        error: null,
        wants: want,
      });
    const messages = (chain: string, signer: string, parts: Part[]) => {
      const want = wants(rules, chain);
      const held = this.on(chain)?.held ?? null;
      const change = action.kind === "rules" ? held : null;
      if (familyOf(chain) === "solana")
        add(
          chain,
          "roles",
          signer,
          "Spending and apps",
          [
            ...this.spending(rules, chain, change),
            ...this.access(rules, chain, change),
          ],
          want,
        );
      else
        for (const part of parts)
          add(
            chain,
            part,
            signer,
            part === "spending" ? "Spending" : "App access",
            part === "spending"
              ? this.spending(rules, chain, change)
              : this.access(rules, chain, change),
            want,
          );
    };
    const own = (chain: string, title: string, part: "owner" | "end") =>
      add(chain, part, this.ownerOn(chain)!.address, title, [
        {
          mark: {},
          title: "Owner",
          text: chainName(chain),
          value:
            action.kind === "owner" ? action.owners[familyOf(chain)]! : "Aomi",
          was: this.ownerOn(chain)!.address,
        },
      ]);

    let chains: string[];
    if (action.kind === "on") {
      chains = this.mine.filter((chain) => action.chains.includes(chain));
      if (chains.length < action.chains.length || chains.includes(ETHEREUM))
        refuse(422, "protection_not_offered");
      for (const chain of chains)
        messages(chain, this.ownerFor(action.owners, chain).address, PARTS);
    } else if (action.kind === "off") {
      chains = this.protectedChains.filter((c) => action.chains.includes(c));
      for (const chain of chains) own(chain, "Aomi owns it again", "end");
    } else if (action.kind === "owner") {
      chains = this.protectedChains.filter(
        (chain) => action.owners[familyOf(chain)],
      );
      for (const chain of chains)
        if (familyOf(chain) === "evm")
          messages(chain, this.ownerFor(action.owners, chain).address, PARTS);
      for (const chain of chains) {
        this.ownerFor(action.owners, chain);
        own(chain, "Hand over", "owner");
      }
    } else {
      chains = this.protectedChains.filter(
        (chain) => this.stale(rules, chain).length,
      );
      for (const chain of chains)
        messages(chain, this.ownerOn(chain)!.address, this.stale(rules, chain));
    }
    const owner = chains[0] && this.ownerOn(chains[0]);
    return {
      id: `plan-${++this.plans}`,
      kind: action.kind,
      revision: this.rules.read().revision,
      lines: action.kind === "on" ? this.lines(rules, chains) : [],
      notes:
        action.kind === "on" && rules.everywhere.length
          ? [`${names(chains)} starts counting at 0. Aomi keeps counting`]
          : action.kind === "off"
            ? [
                `Aomi still checks your rules. ${names(chains)} doesn't any more`,
              ]
            : action.kind === "owner" && owner
              ? [
                  `Until it is done, ${owner.name ?? "the owner of today"} stays the owner.`,
                ]
              : [],
      steps,
      done: false,
      text: "",
      action,
      validUntil: seconds() + this.validFor,
    };
  }

  private spending(
    rules: Rules,
    chain: string,
    held: OnChain | null,
  ): AomiProtectionStepLine[] {
    const [was, wasTo] = held ? spendingOf(held) : [[], []];
    const at = chainName(chain);
    const everywhere = counted(everywhereOn(rules, chain));
    return [
      ...everywhere.map((limit) => ({
        title: symbolOf(limit.token),
        text: `At most, ${PERS[limit.per]} · ${at}`,
        value: limit.amount,
        was:
          was.find(
            ([token, value]) => token === limit.token && value !== limit.amount,
          )?.[1] ?? null,
        mark: { token: limit.token },
      })),
      ...runsOn(rules.addresses, chain).flatMap<AomiProtectionStepLine>(
        (row) =>
          row.limits.length
            ? counted(row.limits).map((limit) => {
                const over = everywhere.find(
                  (one) => one.token === limit.token,
                );
                return {
                  title: symbolOf(limit.token),
                  text: `To ${nameOf("address", row)}, ${PERS[limit.per]}${over ? ` · inside the ${over.amount}` : ""}`,
                  value: limit.amount,
                  was:
                    wasTo
                      .find(([key]) => key === addressKey(row.who))?.[1]
                      .find(
                        ([token, value]) =>
                          token === limit.token && value !== limit.amount,
                      )?.[1] ?? null,
                  mark: { token: limit.token },
                };
              })
            : [
                {
                  title: nameOf("address", row),
                  text: `Runs without asking · ${at}`,
                  value: null,
                  was: null,
                  mark: { address: row.who },
                },
              ],
      ),
    ];
  }

  private access(
    rules: Rules,
    chain: string,
    held: OnChain | null,
  ): AomiProtectionStepLine[] {
    const apps = appsOn(rules, chain);
    const gone = (held ? appsOf(held) : []).filter(
      (who) => !apps.some((app) => app.who === who),
    );
    const line = (who: string, text: string) => ({
      title: nameOf("app", { who }),
      text: `${text} · ${chainName(chain)}`,
      value: null,
      was: null,
      mark: { app: who },
    });
    if (gone.length) return gone.map((who) => line(who, "Not anymore"));
    return apps.length
      ? apps.map(({ who }) => line(who, "Runs without asking"))
      : [
          {
            title: "No app",
            text: `You sign each time · ${chainName(chain)}`,
            value: null,
            was: null,
            mark: {},
          },
        ];
  }

  private lines(rules: Rules, chains: string[]): AomiProtectionPlanLine[] {
    const here = (among: string[]) =>
      chains.filter((chain) => among.includes(chain));
    const tokenChains = (id: string) =>
      here(RULE_CATALOG.tokens.find((one) => one.id === id)?.chains ?? []);
    const everywhere = rules.everywhere.map((limit) => ({
      text: amount(limit),
      mark: { token: limit.token },
      chains: tokenChains(limit.token),
    }));
    return [
      ...everywhere
        .filter((line) => line.chains.length)
        .map((line) => ({
          ...line,
          group: "everywhere" as const,
          on_chain: true,
        })),
      ...rules.apps
        .filter(({ access }) => access === "run")
        .map(({ who, chains }) => ({
          group: "apps" as const,
          text: nameOf("app", { who }),
          mark: { app: who },
          chains: here(chains).filter((chain) => protectable(who, chain)),
          on_chain: true,
        }))
        .filter((line) => line.chains.length),
      ...rules.addresses
        .filter((row) => row.access === "run" && here(row.chains).length)
        .map((row) => ({
          group: "addresses" as const,
          text: [nameOf("address", row), ...row.limits.map(amount)].join(" · "),
          mark: { address: row.who },
          chains: here(row.chains),
          on_chain: true,
        })),
      ...rules.apps.flatMap((row) =>
        row.limits.map((limit) => ({
          group: "inside_app" as const,
          text: `${nameOf("app", row)}: ${amount(limit)}`,
          mark: { app: row.who },
          chains: here(row.chains),
          on_chain: false,
        })),
      ),
      ...everywhere
        .filter((line) => line.chains.length > 1)
        .map((line) => ({
          ...line,
          group: "all_chains" as const,
          on_chain: false,
        })),
    ];
  }

  private payload(step: Step, plan: Plan): AomiSignPayload {
    return payloadFor(step.chain, step.signer, `${plan.id}:${step.id}`, [
      step.title,
      ...step.lines.map(({ title, text, value }) =>
        [title, text, value].filter(Boolean).join(" "),
      ),
    ]);
  }

  /** The plan as a client reads it: the next signature, and what is true now. */
  private shown(plan: Plan): AomiProtectionPlan {
    const { action: _action, validUntil, ...rest } = plan;
    const next = plan.steps.find(({ state }) =>
      ["todo", "rejected"].includes(state),
    );
    const open = [
      ...new Set(
        plan.steps
          .filter(({ state }) => state !== "active")
          .map(({ chain }) => chain),
      ),
    ];
    const signed = plan.steps.some(({ signature }) => signature);
    const done = plan.steps.length > 0 && !open.length;
    return {
      ...rest,
      steps: plan.steps.map(
        ({ signature: _signature, wants: _wants, ...step }) => step,
      ),
      next:
        plan.id && next
          ? {
              step: next.id,
              signer: next.signer,
              chain: next.chain,
              valid_until: validUntil,
              payload: this.payload(next, plan),
            }
          : null,
      done,
      text: done
        ? "Done"
        : plan.steps.length &&
            plan.steps.every(
              ({ state }) => state === "sent" || state === "active",
            )
          ? `Waiting for ${names(open)}`
          : plan.kind === "rules"
            ? `${names(open)} still ${open.length > 1 ? "keep" : "keeps"} the old rules.`
            : signed
              ? `${names(open)} ${open.length > 1 ? "stay as they are." : "stays as it is."}`
              : "Nothing changed.",
    };
  }
}

/** Something to sign for `chain` that says `lines` and nothing else. */
export function payloadFor(
  chain: string,
  signer: string,
  id: string,
  lines: string[],
): AomiSignPayload {
  if (familyOf(chain) === "solana")
    return {
      kind: "solana_transaction",
      transaction_base64: memoTransaction(signer, [id, ...lines].join("\n")),
    };
  return {
    kind: "evm_typed_data",
    typed_data: {
      domain: {
        name: "Fake protection",
        version: "1",
        chainId: Number(chain.slice(7)),
        verifyingContract: "0x00000000000000000000000000000000000000aa",
      },
      types: {
        EIP712Domain: [
          { name: "name", type: "string" },
          { name: "version", type: "string" },
          { name: "chainId", type: "uint256" },
          { name: "verifyingContract", type: "address" },
        ],
        Protection: [
          { name: "owner", type: "address" },
          { name: "id", type: "string" },
          { name: "lines", type: "string[]" },
        ],
      },
      primaryType: "Protection",
      message: { owner: signer, id, lines },
    },
  };
}

/** Whether `result` is `signer`'s signature of exactly this payload. */
export async function signed(
  payload: AomiSignPayload,
  signer: string,
  result: AomiSignResult,
): Promise<boolean> {
  try {
    if (payload.kind === "evm_typed_data")
      return (
        result.kind === "signature" &&
        (await verifyTypedData({
          ...(payload.typed_data as Parameters<typeof verifyTypedData>[0]),
          address: signer as `0x${string}`,
          signature: result.signature as `0x${string}`,
        }))
      );
    if (result.kind !== "transaction") return false;
    const bytes = (text: string) =>
      VersionedTransaction.deserialize(Buffer.from(text, "base64"));
    const [asked, came] = [
      bytes(payload.transaction_base64),
      bytes(result.transaction_base64),
    ];
    const message = came.message.serialize();
    return (
      Buffer.from(asked.message.serialize()).equals(Buffer.from(message)) &&
      came.message.staticAccountKeys[0]!.toBase58() === signer &&
      nacl.sign.detached.verify(
        message,
        came.signatures[0]!,
        came.message.staticAccountKeys[0]!.toBytes(),
      )
    );
  } catch {
    return false;
  }
}

/** What the owner signs for one trade. */
export const tradePayload = (
  chain: string,
  signer: string,
  id: string,
  validFor = 600,
): AomiToSignNow => ({
  step: "trade",
  signer,
  chain,
  valid_until: seconds() + validFor,
  payload: payloadFor(chain, signer, id, ["One trade"]),
});

/**
 * A trade only its owner's wallet can sign, as the server keeps it: each
 * `prepare` makes it again and moves the commit's version on, and the version
 * their card had stays good until the card says something else.
 */
export class FakeOwnerTrade {
  private made = 0;
  private asked?: { seen: number; ask: AomiToSignNow };
  private answer?: string;

  constructor(
    readonly ref: string,
    /** How many signatures it takes. */
    private left = 1,
    /** How long each has, in seconds: a Solana blockhash is good for less. */
    private lives?: number,
  ) {}

  private seen(version: number, now: number) {
    if (version > now || version < (this.asked?.seen ?? now))
      refuse(409, "commit_version_conflict");
  }
  /** The card says something else: what was made for it is gone. */
  moved() {
    this.asked = undefined;
  }

  prepare(
    sign: { chain: string; signer: string },
    version: number,
    now: number,
  ): AomiToSignNow {
    this.seen(version, now);
    const solana = familyOf(sign.chain) === "solana";
    const ask = tradePayload(
      sign.chain,
      sign.signer,
      `${this.ref}:${++this.made}`,
      this.lives ?? (solana ? 50 : 600),
    );
    this.asked = { seen: this.asked?.seen ?? now, ask };
    return ask;
  }

  /** What to sign next, `sent` once it is all signed, or nothing for a no. */
  async submit(
    version: number,
    now: number,
    result: AomiSignResult,
  ): Promise<AomiToSignNow | "sent" | undefined> {
    const answer = JSON.stringify(result);
    if (this.answer)
      return this.answer === answer
        ? "sent"
        : refuse(409, "commit_version_conflict");
    this.seen(version, now);
    if (result.kind === "rejected") return undefined;
    const { asked } = this;
    if (!asked || asked.ask.valid_until <= seconds())
      return refuse(409, "commit_owner_signature_expired");
    const { chain, signer, payload } = asked.ask;
    if (!(await signed(payload, signer, result)))
      return familyOf(chain) === "solana"
        ? refuse(409, "commit_version_conflict")
        : refuse(422, "commit_owner_signature_invalid");
    if (--this.left) return this.prepare({ chain, signer }, version, now);
    this.answer = answer;
    return "sent";
  }
}
