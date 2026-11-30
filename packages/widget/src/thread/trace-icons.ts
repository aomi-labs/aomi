import type { FC, SVGProps } from "react";
import {
  AppWindowIcon,
  ArchiveIcon,
  ArrowDownLeftIcon,
  ArrowsLeftRightIcon,
  ArrowUpRightIcon,
  BankIcon,
  BookOpenIcon,
  BracketsCurlyIcon,
  CheckCircleIcon,
  ClockCounterClockwiseIcon,
  ClockIcon,
  CoinsIcon,
  CopyIcon,
  CurrencyCircleDollarIcon,
  FileCodeIcon,
  FileTextIcon,
  FlameIcon,
  FlaskIcon,
  GasPumpIcon,
  GlobeIcon,
  HashIcon,
  ListIcon,
  ListNumbersIcon,
  MagnifyingGlassIcon,
  NetworkIcon,
  PackageIcon,
  PaperPlaneTiltIcon,
  PencilSimpleLineIcon,
  PercentIcon,
  PlugsIcon,
  ProhibitIcon,
  PuzzlePieceIcon,
  ReceiptIcon,
  RobotIcon,
  ScissorsIcon,
  SealCheckIcon,
  SparkleIcon,
  SquaresFourIcon,
  StackIcon,
  TagIcon,
  TrendUpIcon,
  UserIcon,
  WalletIcon,
  WarningIcon,
  WrenchIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import type { TraceGlyph, TraceIcon } from "@aomi-labs/client/trace";

import { getAgentIcon } from "@/icons/agent-map";
import { getChainIcon } from "@/icons/chain-map";
import { SolanaIcon } from "@/icons/chain-icons";
import { getSkillIcon } from "@/icons/skills/skill-icons";

type Icon = FC<SVGProps<SVGSVGElement>>;

const GLYPHS: Record<TraceGlyph, Icon> = {
  agent: RobotIcon,
  "agent-card": AppWindowIcon,
  allowance: PencilSimpleLineIcon,
  approve: PencilSimpleLineIcon,
  archive: ArchiveIcon,
  block: SquaresFourIcon,
  blocked: ProhibitIcon,
  bridge: PlugsIcon,
  burn: FlameIcon,
  code: BracketsCurlyIcon,
  coins: CoinsIcon,
  contract: FileCodeIcon,
  copies: CopyIcon,
  dollar: CurrencyCircleDollarIcon,
  failed: XCircleIcon,
  gas: GasPumpIcon,
  globe: GlobeIcon,
  hash: HashIcon,
  history: ClockCounterClockwiseIcon,
  incoming: ArrowDownLeftIcon,
  layers: StackIcon,
  list: ListIcon,
  network: NetworkIcon,
  outgoing: ArrowUpRightIcon,
  package: PackageIcon,
  page: FileTextIcon,
  pending: ClockIcon,
  percent: PercentIcon,
  protocol: BankIcon,
  ranked: ListNumbersIcon,
  read: BookOpenIcon,
  receipt: ReceiptIcon,
  search: MagnifyingGlassIcon,
  send: PaperPlaneTiltIcon,
  sign: PencilSimpleLineIcon,
  simulate: FlaskIcon,
  skill: SparkleIcon,
  solana: SolanaIcon,
  success: CheckCircleIcon,
  swap: ArrowsLeftRightIcon,
  tag: TagIcon,
  tool: WrenchIcon,
  trend: TrendUpIcon,
  trim: ScissorsIcon,
  user: UserIcon,
  verified: SealCheckIcon,
  wallet: WalletIcon,
  warning: WarningIcon,
};

/** The Lucide icon or logo a trace icon key stands for. */
export const traceIcon = (key: TraceIcon): Icon => {
  const split = key.indexOf(":");
  if (split < 0) return GLYPHS[key as TraceGlyph];
  const id = key.slice(split + 1);
  switch (key.slice(0, split)) {
    case "chain":
      return getChainIcon(Number(id)) ?? NetworkIcon;
    case "agent":
      return getAgentIcon(id) ?? AppWindowIcon;
    default:
      return getSkillIcon(id) ?? PuzzlePieceIcon;
  }
};
