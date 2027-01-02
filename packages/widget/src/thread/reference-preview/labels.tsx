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

function tokenLabel(
  name: string,
  Icon: Mark,
  card: ReactNode,
  href?: string,
  kept?: Kept,
) {
  return (
    <Preview card={card} link={!!href}>
      {kept?.link ??
        (href ? (
          <a
            className="no-underline"
            href={href}
            rel="noopener noreferrer"
            target="_blank"
          >
            {kept?.rate && <span className="font-[450]">{kept.rate} </span>}
            {marked(name, Icon)}
          </a>
        ) : (
          marked(name, Icon)
        ))}
    </Preview>
  );
}

/** The link as the reply wrote it, its text and the element to show. */
type Written = { text: string | undefined; link: ReactNode };

/** A link's text, or nothing when it holds more than text and emphasis. An
 * image or a control could show a name this text leaves out. */
function plainText(node: ReactNode): string | undefined {
  let text = "";
  for (const child of Children.toArray(node)) {
    const part = !isValidElement<{ children?: ReactNode }>(child)
      ? String(child)
      : child.type === "strong" || child.type === "em"
        ? plainText(child.props.children)
        : undefined;
    if (part === undefined) return undefined;
    text += part;
  }
  return text;
}

const NUMBER = String.raw`\d+(?:,\d{3})*(?:\.\d+)?`;
const AMOUNT = `[~≈<>≤≥+−-]?(?:[$€£]${NUMBER}[KMBT]?|(?!0+x)${NUMBER}(?: ?%| ?bps|x)?)`;
const RANGE = `${AMOUNT}(?: ?[–-] ?${AMOUNT})?`;
const FIGURE = new RegExp(
  `^(?:${RANGE}|\\(${RANGE}\\))(?:(?<=%|bps) AP[YR]| (\\S+))?$`,
);
/** The rate a text starts with. */
const RATE = new RegExp(
  `^(?:${RANGE}(?<=%|bps)|\\(${RANGE}(?<=%|bps)\\))(?=\\s)`,
);
/** One word after a rate. A digit may only follow a letter (`v3`), so no
 * second number, which could belong to the rate, is dropped. */
const WORD =
  /^(?![~≈<>≤≥+−\-\p{Sc}])(?:[^\p{N}]+|\(?\p{L}[\p{L}0-9.]*[,;:)]?)$/u;

/** What stays of the written text: the whole link, or a rate before the
 * verified name. */
type Kept = { link?: ReactNode; rate?: string };

/** A figure stays as written when it is alone, a rate that says APY or APR,
 * or an amount of the `vouched` symbol. Other words could claim a name, so
 * the verified name replaces them. A rate before them stays true without
 * them. An amount may not (`$1.2 million`), so it goes too, and so does
 * `5T` or `0x`, which could be a name. */
function keep(written?: Written, vouched?: string): Kept | undefined {
  if (written?.text === undefined) return undefined;
  const figure = FIGURE.exec(written.text);
  if (figure && (figure[1] === undefined || figure[1] === vouched))
    return { link: written.link };
  const rate = RATE.exec(written.text)?.[0];
  if (!rate) return undefined;
  const words = written.text.slice(rate.length).trim().split(/\s+/);
  return words.every((word) => !word || WORD.test(word)) ? { rate } : undefined;
}

export function FactLabel({
  fact,
  id,
  href,
  written,
}: {
  fact: ReplyFact;
  id?: string;
  href?: string;
  written?: Written;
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
    keep(written, chip.vouched && !chip.lookalike ? label : undefined),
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
  written?: Written;
}) {
  const deployment = chain && address ? { chain, address } : undefined;
  const { match: row, loading } = useRegistryLookup(symbol, deployment);
  if (!row && fallback) return <>{fallback}</>;
  const kept = keep(written, row?.symbol);
  const name =
    row?.symbol ||
    symbol ||
    (address === "native" ? "Native" : shortAddress(address!));
  const Icon = row ? tokenMark(row.icon, name) : CoinsIcon;
  const explorer =
    href ??
    (deployment && linkFor(deployment.chain, deployment.address, "token"));
  if (loading)
    return (
      kept?.link ?? (
        <span data-mark-loading>
          {kept?.rate && `${kept.rate} `}
          {name}
        </span>
      )
    );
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
    kept,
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
  const written = {
    text: plainText(props.children),
    // Without the reply's own title, which could name another token.
    link: <OnchainLink href={href}>{props.children}</OnchainLink>,
  };
  if (fact) return <FactLabel fact={fact} href={href} written={written} />;
  return (
    <RegistryLabel
      chain={chain}
      address={address}
      href={href}
      fallback={kind === "token" ? undefined : link}
      written={written}
    />
  );
}
