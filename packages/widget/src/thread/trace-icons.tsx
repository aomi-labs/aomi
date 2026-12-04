import type { FC, SVGProps } from "react";
import {
  AppWindowIcon,
  ArchiveIcon,
  ArrowDownLeftIcon,
  ArrowsLeftRightIcon,
  ArrowUpRightIcon,
  BracketsCurlyIcon,
  CheckCircleIcon,
  ClockIcon,
  CoinsIcon,
  FileCodeIcon,
  FileMagnifyingGlassIcon,
  FlaskIcon,
  GlobeIcon,
  MagnifyingGlassIcon,
  NetworkIcon,
  PaperPlaneTiltIcon,
  PencilSimpleLineIcon,
  PlugsIcon,
  ProhibitIcon,
  PuzzlePieceIcon,
  ReceiptIcon,
  RobotIcon,
  ScissorsIcon,
  ShieldCheckIcon,
  ShieldIcon,
  StackIcon,
  UserIcon,
  WalletIcon,
  WarningIcon,
  WrenchIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import { getAgentIcon } from "@/icons/agent-map";
import { getChainIcon } from "@/icons/chain-map";
import { SolanaIcon } from "@/icons/chain-icons";
import { PackageMark } from "@/icons/package-mark";
import { TokenCoin } from "@/icons/token-coin";
import { getSkillIcon } from "@/icons/skills/skill-icons";
import { getWalletIcon } from "@/icons/wallet-map";

export type TraceIconComponent = FC<SVGProps<SVGSVGElement>>;

/** The host's glyph names, plus the trace's own context steps. */
const GLYPHS: Record<string, TraceIconComponent> = {
  agent: RobotIcon,
  approve: PencilSimpleLineIcon,
  archive: ArchiveIcon,
  "arrow-down-left": ArrowDownLeftIcon,
  "arrow-up-right": ArrowUpRightIcon,
  bridge: PlugsIcon,
  clock: ClockIcon,
  code: BracketsCurlyIcon,
  coins: CoinsIcon,
  contract: FileCodeIcon,
  "contract-read": FileMagnifyingGlassIcon,
  globe: GlobeIcon,
  network: NetworkIcon,
  pending: ClockIcon,
  prohibit: ProhibitIcon,
  receipt: ReceiptIcon,
  search: MagnifyingGlassIcon,
  send: PaperPlaneTiltIcon,
  shield: ShieldIcon,
  "shield-check": ShieldCheckIcon,
  simulate: FlaskIcon,
  stack: StackIcon,
  success: CheckCircleIcon,
  swap: ArrowsLeftRightIcon,
  tool: WrenchIcon,
  trim: ScissorsIcon,
  user: UserIcon,
  wallet: WalletIcon,
  warning: WarningIcon,
  x: XCircleIcon,
};

const marks = new Map<string, TraceIconComponent>();

/** One icon component per key, kept for the page's life, so rows never
 * remount it. */
function cached(key: string, make: () => TraceIconComponent) {
  let Mark = marks.get(key);
  if (!Mark) {
    Mark = make();
    marks.set(key, Mark);
  }
  return Mark;
}

/** A token's coin: its mark from the icon route, the generic coin for
 * `default`. */
const tokenIcon = (id: string) =>
  cached(`token:${id}`, () => {
    const url =
      id === "default"
        ? undefined
        : `/api/tokens/${encodeURIComponent(id)}/icon`;
    return function TraceToken({ className }) {
      return <TokenCoin iconUrl={url} className={className} />;
    };
  });

/** A package's mark from the icon route, else the package glyph. */
const packageIcon = (id: string) =>
  cached(`package:${id}`, () => {
    const url = `/api/packages/${encodeURIComponent(id)}/icon`;
    return function TracePackage({ className }) {
      return <PackageMark iconUrl={url} className={className} />;
    };
  });

/** `eip155:8453` → Base's mark; a known Solana cluster → Solana's; anything
 * else, `solana:unknown` included, → the generic chain mark. */
const chainIcon = (caip2: string): TraceIconComponent => {
  const [namespace, reference] = caip2.split(":");
  if (namespace === "solana" && reference !== "unknown") return SolanaIcon;
  return (
    (namespace === "eip155" && getChainIcon(Number(reference))) || NetworkIcon
  );
};

export type TracePackageIcon = {
  id: string;
  label: string;
  Icon: TraceIconComponent;
};

/**
 * The icon an icon key stands for: `glyph:<name>`, `chain:<caip2>`,
 * `wallet:<brand>`, `token:<id>` (its round coin; the generic coin when the
 * route has none or it fails to load), `package:<id>` (the Library's icon when the
 * package is there), `agent:<brand>` or `skill:<id>` (a built-in skill).
 * Every one draws in `currentColor`.
 */
export function traceIcon(
  key: string,
  packages?: readonly TracePackageIcon[],
): TraceIconComponent {
  const split = key.indexOf(":");
  const id = key.slice(split + 1);
  switch (key.slice(0, split)) {
    case "glyph":
      return GLYPHS[id] ?? WrenchIcon;
    case "chain":
      return chainIcon(id);
    case "wallet":
      return getWalletIcon(id) ?? WalletIcon;
    case "token":
      return tokenIcon(id);
    case "package":
      return packages?.find((item) => item.id === id)?.Icon ?? packageIcon(id);
    case "agent":
      return getAgentIcon(id) ?? AppWindowIcon;
    case "skill":
      return getSkillIcon(id) ?? PuzzlePieceIcon;
    default:
      return WrenchIcon;
  }
}
