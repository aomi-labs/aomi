import {
  fromBaseUnits,
  shortAddress,
  tokenChainLabel,
  type AomiAccountWallet,
  type PortfolioPosition,
  type PortfolioResponse,
  type PortfolioService,
  type PortfolioToken,
  type PortfolioWallet,
} from "@aomi-labs/client";
import {
  addressKey,
  formatUsd,
  packageName,
  plural,
  shownAmount,
} from "@aomi-labs/client/trace";
import {
  CliError,
  connect,
  err,
  explained,
  json,
  out,
  usage,
  type ConnectFlags,
} from "../context";
import { plain } from "../trace";

export const usd = (amount: number | null) =>
  amount === null
    ? "Unpriced"
    : amount > 0 && amount < 0.01
      ? "<$0.01"
      : formatUsd(amount);

export const ownerOf = (
  row: PortfolioWallet,
  accounts: readonly AomiAccountWallet[],
) =>
  accounts.find((item) => addressKey(item.address) === addressKey(row.wallet));

/** Where a position is: its chain, or the service that holds it. */
export const placeOf = ({ chain, location }: PortfolioPosition): string =>
  location?.name ?? (chain ? tokenChainLabel(chain) : "");

/** `just now`, `12 min ago`, `3 h ago`, `2 days ago`. */
function ago(at: number, now = Date.now() / 1000): string {
  const minutes = Math.round((now - at) / 60);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return `${plural(Math.round(minutes / 1440), "day")} ago`;
}

const row = (name: string, ...cells: string[]) =>
  `    ${[name, ...cells].filter(Boolean).join("  ")}`;

const tokenLine = (token: PortfolioToken) =>
  row(
    `${token.symbol ?? shortAddress(token.address)} · ${tokenChainLabel(token.chain)}`,
    token.decimals === null
      ? ""
      : shownAmount(fromBaseUnits(token.raw, token.decimals)),
    usd(token.usd),
  );

const positionLine = (position: PortfolioPosition, group: string) =>
  row(
    `${position.name || group} · ${placeOf(position)}`,
    // A service position's value is already in its account's balance.
    position.location && position.usd === null
      ? "in its account"
      : usd(position.usd),
  );

function serviceLines(service: PortfolioService): string[] {
  const { location, accounts, coverage } = service;
  const live = location.network === "mainnet";
  if (!accounts.length && coverage !== "failed") return [];
  return [
    `  ${location.name}${live ? "" : ` (${location.network}, not in the total)`}`,
    ...(coverage === "failed" ? ["    could not be read"] : []),
    ...accounts.flatMap((account) => [
      row(
        account.label ?? "Account",
        usd(
          account.usd ??
            (account.equity_usd === null ? null : Number(account.equity_usd)),
        ),
      ),
      ...account.holdings.map((held) =>
        row(`  ${held.symbol}`, shownAmount(held.amount)),
      ),
    ]),
  ];
}

/** One wallet: its total and age, then what the total is made of. */
function walletLines(
  wallet: PortfolioWallet,
  accounts: readonly AomiAccountWallet[],
): string[] {
  const address = shortAddress(wallet.wallet);
  const label = ownerOf(wallet, accounts)?.label;
  const name = label && label !== address ? `${label} (${address})` : address;
  if (!wallet.updated_at)
    return [plain(`${name}  not read yet · aomi portfolio --refresh`)];
  const failed = wallet.chains
    .filter((chain) => chain.coverage === "failed")
    .map((chain) => tokenChainLabel(chain.chain));
  return [
    `${name}  ${usd(wallet.total_usd)} · updated ${ago(wallet.updated_at)}`,
    ...(wallet.tokens.valued.length
      ? ["  Tokens", ...wallet.tokens.valued.map(tokenLine)]
      : []),
    ...wallet.packages
      .filter((group) => group.positions.length)
      .flatMap((group) => {
        const name = group.name ?? packageName(group.package);
        return [
          `  ${name}`,
          ...group.positions.map((position) => positionLine(position, name)),
        ];
      }),
    ...(wallet.services ?? []).flatMap(serviceLines),
    ...(wallet.unpriced ? [`  ${wallet.unpriced} unpriced, not counted`] : []),
    ...(failed.length ? [`  Could not read ${failed.join(", ")}`] : []),
  ].map(plain);
}

/** What `aomi portfolio` and the chat screen's `/portfolio` print. */
export const portfolioText = (
  wallets: readonly PortfolioWallet[],
  accounts: readonly AomiAccountWallet[],
) => wallets.map((row) => walletLines(row, accounts).join("\n")).join("\n\n");

export async function portfolio(
  flags: ConnectFlags & {
    json?: boolean;
    refresh?: boolean;
    wallet?: string[];
  },
): Promise<void> {
  const aomi = await connect(flags);
  const guest = aomi.auth.mode === "guest";
  if (guest && !flags.wallet)
    throw new CliError(
      "Sign in with aomi login, or pass --wallet <address>",
      3,
    );
  const accounts = guest ? [] : await explained(aomi.account.wallets.list());
  // Any other address is a watched one.
  const asked = flags.wallet?.map((id) => {
    const own = accounts.find((item) => item.id === id);
    if (!own && /^w_/.test(id))
      throw usage(`No wallet ${id}; see aomi wallets`);
    return own?.address ?? id;
  });
  const wallets = [...new Set(asked ?? accounts.map((item) => item.address))];
  if (!wallets.length) return flags.json ? undefined : out("No wallets yet");
  let read: PortfolioResponse | undefined;
  if (flags.refresh) {
    err("Reading balances…");
    for await (read of aomi.portfolio.refresh(wallets));
  } else read = await aomi.portfolio.get({ wallets, stored: true });
  const rows = read?.wallets ?? [];
  if (flags.json) return rows.forEach((item) => json(item));
  if (!rows.length)
    return out("Nothing stored yet; read it now with aomi portfolio --refresh");
  out(portfolioText(rows, accounts));
}
