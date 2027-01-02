import { useTraceAttribution } from "@/thread/trace-attribution";
import {
  Children,
  isValidElement,
  type ReactNode,
  useEffect,
  useMemo,
  type ComponentPropsWithoutRef,
  useContext,
  createContext,
} from "react";
import {
  normalizeSolanaCluster,
  shortAddress,
  type ReplyFact,
} from "@aomi-labs/client";
import { addressKey, type TraceToolPart } from "@aomi-labs/client/trace";
import { CoinsIcon } from "@/icons/ui-icons";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import {
  tokenMark,
  useRegistryLookup,
} from "@/composer/capability-composer/tokens";
import { resolveReference } from "@/composer/capability-composer/references";
import {
  useCapabilityCatalog,
  usePackagePickerItems,
  walletPickerItems,
} from "@/composer/capability-composer/catalog";
import type { PickerItem } from "@/composer/capability-composer/model";
import { useOptionalCapabilityComposer } from "@/composer/capability-composer/provider";
import { useAomiWalletKit } from "@/wallet/context";
import { traceIcon } from "../trace-icons";
import { explorerUrl } from "../explorer-links";
import {
  OnchainLink,
  recognizeOnchainLink,
  explorerIcon,
} from "../onchain-link";
import { Header, Network, Preview, Row, Rows, type Mark } from "./card";
import { quote } from "./movement";
import { Transaction, Transfer } from "./transfer";
import { TokenDetail, WalletDetail } from "./identity";

export const Reply = createContext<{
  facts: ReadonlyMap<string, ReplyFact | undefined>;
  tools: readonly TraceToolPart[];
} | null>(null);

export function marked(name: string, Icon?: Mark) {
  return (
    <span className="font-[450] [overflow-wrap:anywhere]">
      {Icon && (
        <span
          aria-hidden="true"
          className="mr-[0.21em] inline-flex size-[0.88em] items-center justify-center align-[-0.09em] opacity-80"
        >
          <Icon className="size-full" />
        </span>
      )}
      {name}
    </span>
  );
}

export function linkFor(
  chain: string,
  address: string,
  kind: "tx" | "address" | "token",
) {
  return (
    explorerUrl(
      normalizeSolanaCluster(chain) ?? Number(chain.split(":")[1]),
      kind,
      address,
    ) ?? undefined
  );
}

function tokenLabel(name: string, Icon: Mark, card: ReactNode, href?: string) {
  return (
    <Preview card={card} link={!!href}>
      {href ? (
        <a
          className="no-underline"
          href={href}
          rel="noopener noreferrer"
          target="_blank"
        >
          {marked(name, Icon)}
        </a>
      ) : (
        marked(name, Icon)
      )}
    </Preview>
  );
}

export function FactLabel({
  fact,
  id,
  href,
}: {
  fact: ReplyFact;
  id?: string;
  href?: string;
}) {
  const context = useContext(Reply);
  const { packages } = useTraceAttribution();
  const chip = fact.chip;
  if (chip?.kind !== "token" && chip?.kind !== "contract") return null;
  const { chain, address, label } = chip;
  const Icon = traceIcon(chip.icon, packages, {
    symbol: label,
    badge: chip.kind === "token" ? chip.badge : undefined,
  });
  if (chip.kind === "contract") {
    // A package can issue several tokens. Only the same call's verified
    // token can clarify this exact contract. Keep its brand and preview.
    const source =
      context && id && context.facts.get(id) === fact
        ? context.tools.find(
            (tool) =>
              !("codeCallId" in tool) &&
              tool.display?.references?.[id] === fact,
          )
        : undefined;
    // Stored answers can predate host labels. Additional subjects may
    // have moved into details when the original row was folded.
    const display = source?.display;
    const matches =
      display &&
      [
        ...display.chips,
        ...(display.details?.flatMap(({ chip }) => (chip ? [chip] : [])) ?? []),
      ].filter(
        (candidate) =>
          candidate.kind === "token" &&
          candidate.chain === chain &&
          addressKey(candidate.address) === addressKey(address),
      );
    // The host can repeat the subject in a detail. Every copy must
    // agree with the contract and with all other copies.
    const symbol = matches?.[0]?.label;
    const inline =
      symbol &&
      chip.name &&
      matches?.every(
        (token) =>
          token.kind === "token" &&
          token.vouched !== false &&
          !token.lookalike &&
          token.name === chip.name &&
          token.label === symbol,
      )
        ? symbol
        : label;
    return (
      <Preview
        card={
          <>
            <Header
              Icon={Icon}
              title={chip.name || label}
              detail={<Network chain={chain} />}
            />
            <Rows>
              <Row label="Contract">
                <OnchainLink href={linkFor(chain, address, "address")}>
                  {shortAddress(address)}
                </OnchainLink>
              </Row>
            </Rows>
          </>
        }
      >
        {marked(inline, Icon)}
      </Preview>
    );
  }
  const pair = context && id && quote(context.facts, id);
  const Mark = chip.vouched === false ? CoinsIcon : Icon;
  return tokenLabel(
    label,
    Mark,
    pair ? (
      <Transfer pair={pair} minimum={pair.minimum} />
    ) : (
      <TokenDetail
        symbol={label}
        name={chip.name}
        Icon={Mark}
        deployment={{ chain, address }}
        href={href ?? linkFor(chain, address, "token")}
        unverified={chip.vouched === false ? "Unverified token" : undefined}
      />
    ),
    href,
  );
}

const textOf = (node: ReactNode): string =>
  Children.toArray(node)
    .map((child) =>
      isValidElement<{ children?: ReactNode }>(child)
        ? textOf(child.props.children)
        : String(child),
    )
    .join("");

/** Whether a link's text is a figure, alone or with the token's own symbol.
 * Any other text only claims a name, so the verified name replaces it. */
function isFigure(text: string, symbol = "") {
  const rest = text
    .trim()
    .replace(/^[~≈<>≤≥+−-]*\s*[$€£]?\d[\d,.]*\s*(?:%|[KMBT]\b)?\s*/i, "");
  return (
    rest !== text.trim() &&
    ["", "apy", "apr", symbol.toLowerCase()].includes(rest.toLowerCase())
  );
}

export function RegistryLabel({
  chain,
  address,
  symbol = "",
  href,
  fallback,
  written,
}: {
  chain?: string;
  address?: string;
  symbol?: string;
  href?: string;
  fallback?: ReactNode;
  /** The link as the reply wrote it, kept when its text is a figure. */
  written?: { text: string; link: ReactNode };
}) {
  const deployment = chain && address ? { chain, address } : undefined;
  const { match: row, loading } = useRegistryLookup(symbol, deployment);
  if (!row && fallback) return <>{fallback}</>;
  if (written && isFigure(written.text, row?.symbol))
    return <>{written.link}</>;
  const name =
    row?.symbol ||
    symbol ||
    (address === "native" ? "Native" : shortAddress(address!));
  const Icon = row ? tokenMark(row.icon, name) : CoinsIcon;
  const explorer =
    href ??
    (deployment && linkFor(deployment.chain, deployment.address, "token"));
  if (loading) return <span data-mark-loading>{name}</span>;
  return tokenLabel(
    name,
    Icon,
    <TokenDetail
      symbol={name}
      Icon={Icon}
      name={row?.name}
      deployment={deployment}
      deployments={row?.deployments}
      href={explorer}
      unverified={!row ? "No verified token match" : undefined}
    />,
    href,
  );
}

export function OwnedLabel({ id }: { id: string }) {
  return useOptionalCapabilityComposer() ? (
    <ChatOwnedLabel id={id} />
  ) : (
    <ReceiptOwnedLabel id={id} />
  );
}

function ChatOwnedLabel({ id }: { id: string }) {
  return <CatalogOwnedLabel id={id} catalog={useCapabilityCatalog()} />;
}

/** Run receipts render outside the chat composer, so read wallets and packages directly. */
function ReceiptOwnedLabel({ id }: { id: string }) {
  const { wallets } = useAomiWalletKit();
  const packages = usePackagePickerItems({ includeInactive: true });
  const catalog = useMemo(
    () => [...walletPickerItems(wallets), ...packages],
    [wallets, packages],
  );
  return <CatalogOwnedLabel id={id} catalog={catalog} />;
}

function CatalogOwnedLabel({
  id,
  catalog,
}: {
  id: string;
  catalog: readonly PickerItem[];
}) {
  const portfolio = useOptionalPortfolio();
  const load = portfolio?.load;
  useEffect(() => {
    load?.();
  }, [load]);
  const ref = resolveReference(id, "", catalog, portfolio);
  const wallet = id.startsWith("wallet:")
    ? catalog.find(
        (item) =>
          item.kind === "wallet" && item.walletIds?.includes(id.slice(7)),
      )
    : undefined;
  const name = ref.label || wallet?.label;
  const address =
    ref.owner ??
    wallet?.walletAddresses?.[wallet.walletIds!.indexOf(id.slice(7))];
  const position = id.startsWith("position:");
  if (!name) {
    const loading =
      position && (portfolio?.updating || portfolio?.status === "loading");
    return (
      <span className="text-aomi-muted">
        {loading
          ? "Loading position…"
          : position
            ? "No matching live position"
            : "Reference unavailable"}
      </span>
    );
  }
  if (wallet && address)
    return (
      <Preview
        card={<WalletDetail address={address} name={name} Icon={ref.Icon} />}
      >
        {marked(name, ref.Icon)}
      </Preview>
    );
  return (
    <Preview
      card={
        <>
          <Header
            Icon={ref.Icon}
            title={name}
            detail={
              ref.chain ? (
                <Network chain={ref.chain} />
              ) : position ? (
                "Position"
              ) : (
                "Wallet"
              )
            }
          />
          {ref.holding && (
            <div
              title={ref.exact}
              className="type-title-page mt-3 font-medium tracking-tight tabular-nums"
            >
              {ref.holding}
            </div>
          )}
          <Rows>
            {ref.usd && <Row label="Value">{ref.usd}</Row>}
            {ref.description && <Row label="Protocol">{ref.description}</Row>}
            {ref.wallet && <Row label="Wallet">{ref.wallet}</Row>}
            {address && (
              <Row label="Address">
                <span title={address}>{shortAddress(address)}</span>
              </Row>
            )}
          </Rows>
        </>
      }
    >
      {marked(name, ref.Icon)}
    </Preview>
  );
}

export function ReplyLink(props: ComponentPropsWithoutRef<"a">) {
  const context = useContext(Reply);
  const explorer = props.href && recognizeOnchainLink(props.href);
  const plain = <OnchainLink {...props} />;
  if (!context || !explorer) return plain;
  const { href, chainId } = explorer;
  const url = new URL(href);
  const [kind, identifier] = url.pathname.split("/").slice(-2);
  const chain = chainId
    ? "eip155:" + chainId
    : normalizeSolanaCluster(url.searchParams.get("cluster") ?? "mainnet");
  if (!chain || !kind || !identifier) return plain;
  const link = (
    <Preview
      link
      wide={kind === "tx"}
      card={
        <Transaction
          chain={chain}
          hash={kind === "tx" ? identifier : undefined}
          identifier={shortAddress(identifier)}
          kind={kind}
          Icon={explorerIcon(explorer)}
        />
      }
    >
      {plain}
    </Preview>
  );
  if (kind === "tx" || kind === "block") return link;
  const address = chainId ? identifier.toLowerCase() : identifier;
  const fact = Array.from(context.facts.values()).find(
    (f) =>
      f?.entity === "token:" + chain + "/" + address &&
      f.chip?.kind === "token",
  );
  const text = textOf(props.children);
  if (fact)
    return isFigure(text, fact.chip?.label) ? (
      link
    ) : (
      <FactLabel fact={fact} href={href} />
    );
  return (
    <RegistryLabel
      chain={chain}
      address={address}
      href={href}
      fallback={kind === "token" ? undefined : link}
      written={{ text, link }}
    />
  );
}
