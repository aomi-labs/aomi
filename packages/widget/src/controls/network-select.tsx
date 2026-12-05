"use client";

import { cn } from "@/lib/cn";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
  type MouseEvent,
  type PointerEvent,
  type SVGProps,
} from "react";
import type { Chain } from "viem";
import { CaretDownIcon, SparkleIcon } from "@/icons/ui-icons";
import { Button } from "@/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { getChainIcon } from "@/icons/chain-map";
import { SolanaIcon } from "@/icons/chain-icons";
import { useAomiWalletKit } from "@/wallet/context";
import { controlSelectTriggerClass } from "./control-menu";
import { evmNetworkDescription } from "./network-metadata";

export type NetworkSelectProps = {
  className?: string;
  chains?: readonly Chain[];
  /** Loose glyphs in a row instead of overlapping chips (the chat header). */
  flat?: boolean;
};

type GlyphIcon = FC<SVGProps<SVGSVGElement>>;

type Network = {
  key: string;
  name: string;
  description: string;
  Icon?: GlyphIcon;
  /** One-letter mark when no brand icon exists. */
  fallback: string;
  isTestnet: boolean;
};

/** Logos shown in the closed pill; the rest live in the popover. */
const STACK_SIZE = 4;
/** Lets the pointer cross the gap between pill and popover without closing. */
const HOVER_CLOSE_DELAY_MS = 140;

/** Touch taps emit pointerenter before click; let click own open/close. */
const isTouch = (event: PointerEvent) =>
  event.pointerType === "touch" || event.pointerType === "pen";

/**
 * Aomi routes every action to its chain and bridges on its own, so this is a
 * showcase of supported networks rather than a switcher.
 */
export const NetworkSelect: FC<NetworkSelectProps> = ({
  className,
  chains,
  flat = false,
}) => {
  const adapter = useAomiWalletKit();
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const hoverOpened = useRef(false);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const evmChains =
    chains ?? adapter.supportedNetworks?.evm ?? adapter.supportedChains ?? [];
  const solanaNetworks = adapter.supportedNetworks?.solana ?? [];

  const networks = useMemo<Network[]>(
    () => [
      ...evmChains.map((chain) => ({
        key: `evm:${chain.id}`,
        name: chain.name.replace(/ (Mainnet|One)$/, ""),
        description: evmNetworkDescription(chain),
        Icon: getChainIcon(chain.id),
        // One letter: two do not fit the 16–18 px circle at the label size.
        fallback: (chain.nativeCurrency?.symbol ?? chain.name).slice(0, 1),
        isTestnet: chain.testnet === true,
      })),
      ...solanaNetworks.map((network) => ({
        key: `solana:${network.id}`,
        name: network.label,
        description: "L1 · SOL",
        Icon: SolanaIcon,
        fallback: "S",
        isTestnet: network.cluster !== "solana:mainnet",
      })),
    ],
    [evmChains, solanaNetworks],
  );
  const mainnets = networks.filter((network) => !network.isTestnet);
  const shown = mainnets.length > 0 ? mainnets : networks;
  // The pill always ends on Solana, when supported, so both families show.
  const solana = shown.find((network) => network.key.startsWith("solana:"));
  const stack = solana
    ? [
        ...shown
          .filter((network) => network !== solana)
          .slice(0, STACK_SIZE - 1),
        solana,
      ]
    : shown.slice(0, STACK_SIZE);
  const testnetCount = networks.length - mainnets.length;

  if (networks.length <= 1) return null;

  const changeOpen = (next: boolean) => {
    if (!next) hoverOpened.current = false;
    setOpen(next);
  };
  const hoverOpen = (event: PointerEvent) => {
    if (isTouch(event)) return;
    clearTimeout(closeTimer.current);
    if (!open) hoverOpened.current = true;
    setOpen(true);
  };
  const hoverClose = (event: PointerEvent) => {
    if (isTouch(event)) return;
    closeTimer.current = setTimeout(
      () => changeOpen(false),
      HOVER_CLOSE_DELAY_MS,
    );
  };
  // Hover already opened the menu, so the click that follows means "open",
  // not "toggle closed". Keyboard activation (detail 0) still toggles.
  const keepHoverOpen = (event: MouseEvent) => {
    if (!hoverOpened.current || event.detail === 0) return;
    hoverOpened.current = false;
    event.preventDefault();
  };

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild onClick={keepHoverOpen}>
        <Button
          variant="ghost"
          aria-label="Supported networks"
          data-aomi-network-select-trigger
          onPointerEnter={hoverOpen}
          onPointerLeave={hoverClose}
          className={cn(
            controlSelectTriggerClass,
            "group/networks w-auto justify-start",
            className,
          )}
        >
          <span
            className={cn("flex items-center", flat && "gap-0.5")}
            aria-hidden="true"
          >
            {stack.map((network, index) => (
              <span
                key={network.key}
                data-network={network.key}
                style={{
                  zIndex: STACK_SIZE - index,
                  // Keep closed geometry stable before hydration/CSS settles.
                  marginLeft:
                    !flat && index > 0 ? (open ? 1 : -3) : undefined,
                }}
                className={cn(
                  "relative flex h-[18px] items-center justify-center rounded-full type-label font-semibold uppercase",
                  flat
                    ? "text-aomi-muted w-4"
                    : "border-aomi-border-soft bg-aomi-raised text-aomi-fg w-[18px] border transition-[margin] duration-slow ease-aomi motion-reduce:transition-none",
                )}
              >
                {network.Icon ? (
                  <network.Icon className="size-3" />
                ) : (
                  network.fallback
                )}
              </span>
            ))}
          </span>
          <span className="truncate">All networks</span>
          <CaretDownIcon
            aria-hidden="true"
            className="size-3 shrink-0 opacity-60"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        onPointerEnter={hoverOpen}
        onPointerLeave={hoverClose}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        className="w-[280px] overflow-hidden p-0"
      >
        <div className="px-4 pb-3 pt-4">
          <p className="text-aomi-fg flex items-center gap-1.5 type-meta font-medium">
            <SparkleIcon className="text-aomi-accent size-3.5" />
            Every network, no switching
          </p>
          <p className="text-aomi-muted mt-1 type-label">
            Just say where. Aomi runs each step on the right chain and bridges
            between them when it needs to.
          </p>
        </div>
        <ul
          aria-label="Supported networks"
          className="flex max-h-[248px] flex-wrap justify-center gap-1.5 overflow-y-auto overscroll-contain px-4 pb-4"
        >
          {shown.map((network, index) => (
            <li
              key={network.key}
              title={`${network.name} · ${network.description}`}
              style={{ animationDelay: `${Math.min(index, 12) * 22}ms` }}
              className="group/network border-aomi-border-soft hover:border-aomi-muted-soft hover:bg-aomi-hover animate-in fade-in-0 zoom-in-95 fill-mode-both flex items-center gap-1.5 rounded-full border py-0.5 pl-1 pr-2.5 transition-colors duration-slow motion-reduce:animate-none motion-reduce:transition-none"
            >
              <span className="text-aomi-muted type-label flex size-5 shrink-0 items-center justify-center font-semibold uppercase transition-transform duration-base ease-aomi group-hover/network:rotate-[-8deg] group-hover/network:scale-110 motion-reduce:transition-none">
                {network.Icon ? (
                  <network.Icon className="size-4" />
                ) : (
                  network.fallback
                )}
              </span>
              <span className="text-aomi-fg whitespace-nowrap type-label">
                {network.name}
              </span>
            </li>
          ))}
        </ul>
        {testnetCount > 0 && mainnets.length > 0 && (
          <p className="border-aomi-border-soft text-aomi-muted border-t px-4 py-2 type-label">
            Plus {testnetCount} {testnetCount === 1 ? "testnet" : "testnets"}{" "}
            for trying things out.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
};
