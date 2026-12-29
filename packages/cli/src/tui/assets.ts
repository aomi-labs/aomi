import {
  tokenChainLabel,
  type Aomi,
  type AomiAccountWallet,
  type CapabilitySelection,
  type PortfolioWallet,
} from "@aomi-labs/client";
import { addressKey, parseTokenSearch } from "@aomi-labs/client/trace";
import { ownerOf, placeOf, portfolioText, usd } from "../commands/portfolio";
import { plain } from "../trace";

type Choice = CapabilitySelection & { label: string; description: string };
const deployment = (chain: string, address: string) =>
  chain + "/" + addressKey(address);

const deploymentNetworks = (deployments: readonly string[]) =>
  deployments.map((d) => tokenChainLabel(d.split("/")[0]!)).join(", ");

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
    const { wallets: rows } = await this.client.portfolio.get(
      { wallets: this.accounts().map((w) => w.address), stored: true },
      { signal: this.controller.signal },
    );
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
  async portfolio() {
    const rows = await this.stored(true);
    return rows.length
      ? portfolioText(rows, this.accounts())
      : "No stored holdings yet. Ask Aomi to check your portfolio.";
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
      const owner = ownerOf(w, this.accounts());
      if (!owner || (wallets.length && !wallets.includes(owner.id))) continue;
      for (const pkg of w.packages)
        for (const p of pkg.positions) {
          if (chains.length && !chains.includes(p.chain ?? "")) continue;
          choices.push({
            kind: "position",
            label: plain(p.name || pkg.name || p.kind),
            id: p.key,
            package: pkg.package,
            description: [
              "Position",
              pkg.name,
              placeOf(p),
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
          },
        ];
        tokens.set(t.group, {
          kind: "token",
          id: deployments[0]!,
          deployments,
          holdings,
          label: plain(t.symbol),
          description: "Held · " + deploymentNetworks(deployments),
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
            "Token · " + t.name + " · " + deploymentNetworks(deployments),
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
