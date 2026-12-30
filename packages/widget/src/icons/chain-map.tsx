import type { FC, SVGProps } from "react";
import {
  ArcIcon,
  ArbitrumIcon,
  AvalancheIcon,
  BaseIcon,
  BnbIcon,
  BaseSepoliaIcon,
  EthereumIcon,
  GnosisIcon,
  HyperEvmIcon,
  LineaIcon,
  MegaETHIcon,
  MonadIcon,
  OptimismIcon,
  PlasmaIcon,
  PolygonIcon,
  RobinhoodIcon,
  UnichainIcon,
  SepoliaIcon,
} from "./chain-icons";

const CHAIN_ICONS: Record<number, FC<SVGProps<SVGSVGElement>>> = {
  1: EthereumIcon,
  137: PolygonIcon,
  42161: ArbitrumIcon,
  8453: BaseIcon,
  84532: BaseSepoliaIcon,
  10: OptimismIcon,
  11155111: SepoliaIcon,
  59144: LineaIcon,
  59141: LineaIcon,
  143: MonadIcon,
  10143: MonadIcon,
  4663: RobinhoodIcon,
  4326: MegaETHIcon,
  43114: AvalancheIcon,
  56: BnbIcon,
  100: GnosisIcon,
  130: UnichainIcon,
  999: HyperEvmIcon,
  9745: PlasmaIcon,
  5042: ArcIcon,
  5042002: ArcIcon,
};

/**
 * Get the icon component for a chain ID.
 * Returns undefined for unknown chains.
 */
export function getChainIcon(
  chainId: number,
): FC<SVGProps<SVGSVGElement>> | undefined {
  return CHAIN_ICONS[chainId];
}
