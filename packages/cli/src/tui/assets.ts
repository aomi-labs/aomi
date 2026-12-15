import {
  shortAddress,
  type Aomi,
  type AomiAccountWallet,
  type CapabilitySelection,
  type PortfolioWallet,
} from "@aomi-labs/client";
import { parseTokenSearch } from "@aomi-labs/client/trace";
import { network } from "./references";
import { plain } from "../trace";

type Choice = CapabilitySelection & { label: string; description: string };
const usd = (amount: number | null) =>
  amount === null
    ? "Unpriced"
    : amount > 0 && amount < 0.01
      ? "<$0.01"
      : "$" +
        amount.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
const key = (address: string) =>
  address.startsWith("0x") ? address.toLowerCase() : address;
const deployment = (chain: string, address: string) =>
  chain + "/" + key(address);

/** One signed-in account. Only stored, valued assets can contribute holdings. */
export class Assets {
  private cache?: Promise<PortfolioWallet[]>;
  private controller = new AbortController();
  readonly names = new Map<string, string>();
  constructor(
    private client: Aomi,
    private accounts: () => readonly AomiAccountWallet[],
  ) {}
  close() {
    this.controller.abort();
  }
  private async load() {
    const addresses = this.accounts().map((w) => w.address);
    const rows: PortfolioWallet[] = [];
    for (let i = 0; i < addresses.length; i += 10) {
      const page = await this.client.raw.getPortfolio(
        { wallets: addresses.slice(i, i + 10), stored: true },
        { signal: this.controller.signal },
      );
      rows.push(...page.wallets);
    }
    for (const w of rows) {
      for (const token of w.tokens.valued)
        if (token.symbol)
          this.names.set(
            "token:" + deployment(token.chain, token.address),
            plain(token.symbol),
          );
      for (const pkg of w.packages)
        for (const p of pkg.positions)
          this.names.set(
            "position:" + p.key,
            plain(p.name || pkg.name || p.kind),
          );
    }
    return rows;
  }
  stored(refresh = false) {
    if (!this.accounts().length) return Promise.resolve([]);
    if (!this.cache || refresh)
      this.cache = this.load().catch((e: unknown) => {
        this.cache = undefined;
        throw e;
      });
    return this.cache;
  }
  private owner(w: PortfolioWallet) {
    return this.accounts().find((a) => key(a.address) === key(w.wallet));
  }
  async portfolio() {
    const rows = await this.stored(true);
    if (!rows.length)
      return "No stored holdings yet. Ask Aomi to check your portfolio.";
    return rows
      .map((w) =>
        [
          (this.owner(w)?.label ?? shortAddress(w.wallet)) +
            "  " +
            usd(w.total_usd) +
            " · stored " +
            new Date(w.updated_at * 1000).toLocaleString(),
          ...w.tokens.valued.map(
            (t) =>
              "  " +
              (t.symbol ?? shortAddress(t.address)) +
              " · " +
              network(t.chain) +
              "  " +
              (t.amount ?? "") +
              "  " +
              usd(t.usd),
          ),
          ...w.packages.flatMap((pkg) =>
            pkg.positions.map(
              (p) =>
                "  " +
                (p.name || pkg.name || p.kind) +
                " · " +
                network(p.chain) +
                "  " +
                usd(p.usd),
            ),
          ),
          ...(w.unpriced ? [w.unpriced + " unpriced"] : []),
        ].join("\n"),
      )
      .join("\n\n");
  }
  async search(
    query: string,
    signal: AbortSignal,
    scope: CapabilitySelection[],
  ) {
    const chains = scope.filter((s) => s.kind === "chain").map((s) => s.id);
    const wallets = scope
      .filter((s) => s.kind === "wallet")
      .flatMap((s) => s.walletIds ?? [s.id]);
    const allowed = (chain: string) => !chains.length || chains.includes(chain);
    const [held, registry] = await Promise.allSettled([
      this.stored(),
      query
        ? this.client.raw
            .searchTokens(
              {
                q: query,
                limit: 8,
                chain: chains.length === 1 ? chains[0] : undefined,
              },
              { signal },
            )
            .then(parseTokenSearch)
        : Promise.resolve([]),
    ]);
    if (signal.aborted) return [];
    if (registry.status === "rejected" && held.status === "rejected")
      throw registry.reason;
    const choices: Choice[] = [];
    const tokens = new Map<string, Choice>();
    for (const w of held.status === "fulfilled" ? held.value : []) {
      const owner = this.owner(w);
      if (!owner || (wallets.length && !wallets.includes(owner.id))) continue;
      for (const pkg of w.packages)
        for (const p of pkg.positions) {
          if (!allowed(p.chain)) continue;
          choices.push({
            kind: "position",
            label: plain(p.name || pkg.name || p.kind),
            id: p.key,
            package: pkg.package,
            ownership: "controlled",
            description: [
              "Position",
              pkg.name,
              network(p.chain),
              owner.label,
              usd(p.usd),
            ]
              .filter(Boolean)
              .join(" · "),
          });
        }
      for (const t of w.tokens.valued) {
        if (!allowed(t.chain) || !t.symbol) continue;
        const id = deployment(t.chain, t.address);
        const existing = tokens.get(t.group);
        const deployments = [
          ...new Set([...(existing?.deployments ?? []), id]),
        ];
        const holdings = [
          ...(existing?.holdings ?? []),
          {
            deployment: id,
            wallet: w.wallet,
            ownership: "controlled" as const,
          },
        ];
        tokens.set(t.group, {
          kind: "token",
          id: deployments[0]!,
          deployments,
          holdings,
          label: plain(t.symbol),
          description:
            "Held · " +
            deployments.map((d) => network(d.split("/")[0]!)).join(", "),
        });
      }
    }
    const q = query.toLowerCase();
    const local = [...tokens.values(), ...choices].filter((c) =>
      [c.label, c.description, c.id, c.package].some((s) =>
        s?.toLowerCase().includes(q),
      ),
    );
    const known = new Set(local.flatMap((c) => c.deployments ?? []));
    if (registry.status === "fulfilled")
      for (const t of registry.value) {
        const deployments = t.deployments
          .filter((d) => allowed(d.chain))
          .map((d) => deployment(d.chain, d.address));
        if (!deployments.length || deployments.some((d) => known.has(d)))
          continue;
        for (const d of deployments)
          this.names.set("token:" + d, plain(t.symbol));
        local.push({
          kind: "token",
          id: deployments[0]!,
          deployments,
          label: plain(t.symbol),
          description:
            "Token · " +
            t.name +
            " · " +
            deployments.map((d) => network(d.split("/")[0]!)).join(", "),
        });
      }
    if (
      !local.length &&
      (held.status === "rejected" || registry.status === "rejected")
    )
      throw new Error("Assets unavailable");
    return local;
  }
}
