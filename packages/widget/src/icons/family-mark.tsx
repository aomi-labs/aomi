import type { FC, SVGProps } from "react";
import {
  ArbitrumIcon,
  BaseIcon,
  EthereumIcon,
  SolanaIcon,
} from "./chain-icons";
import { MarkStack } from "./mark-stack";

const LOGOS: Record<"evm" | "svm", FC<SVGProps<SVGSVGElement>>[]> = {
  evm: [EthereumIcon, BaseIcon, ArbitrumIcon],
  svm: [SolanaIcon],
};

/** A wallet family as its networks' logos: three stacked for EVM, or Solana. */
export function FamilyMark({ family }: { family: "evm" | "svm" }) {
  const marks = LOGOS[family].map((Logo, index) => (
    <Logo key={index} className="size-3" aria-hidden />
  ));
  return marks.length > 1 ? (
    <MarkStack marks={marks} />
  ) : (
    <span className="bg-aomi-surface-2 text-aomi-fg flex size-[18px] shrink-0 items-center justify-center rounded-full">
      {marks}
    </span>
  );
}
