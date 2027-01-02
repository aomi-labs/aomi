"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAomiWalletKit } from "@/wallet/context";
import { useSheetChannel } from "@/wallet/picker/picker-context";
import { CLOSED_SHEET, sheetReducer, type SheetState } from "./sheet-machine";
import { useSheetFlow, type SheetFlow } from "./use-sheet-flow";
import { useWalletAppSwitch } from "./use-wallet-app-switch";

export { WalletSignInOptionsContext } from "@/wallet/picker/picker-context";

/**
 * Why a page asks to sign in. `text` is one muted row under the header; with a
 * `title`, the header itself says it, under `marks`. The choices never change.
 */
export type SheetPurpose = {
  icon?: ReactNode;
  title?: string;
  /** What is being connected: Aomi's mark, then the app's. */
  marks?: readonly ReactNode[];
  text?: string;
};

type OpenOptions = {
  purpose?: SheetPurpose;
  continueKey?: string;
  /** Let guests choose a sign-in method even with a wallet connected. */
  chooseSignIn?: boolean;
};

export type WalletPickerContextValue = {
  open: boolean;
  /** Opens the sheet for whatever the user needs next: sign in, verify or add. */
  openPicker: (options?: OpenOptions) => void;
  /** Consume only after this picker authenticated the owner of the restored thread. */
  takeLogin?: (key: string, userId: string) => boolean;
  /** The purpose of the open sign-in, if its opener gave one. */
  purpose?: SheetPurpose;
  closePicker: () => void;
  sheet: SheetState;
  flow: SheetFlow;
};

const WalletPickerContext = createContext<WalletPickerContextValue | null>(
  null,
);

const OPEN_WALLET_PICKER_EVENT = "aomi:open-wallet-picker";

/** Open the wallet sheet from host-owned overlays outside the widget. */
export function requestWalletPickerOpen() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(OPEN_WALLET_PICKER_EVENT));
}

/**
 * Owns the frame's one wallet sheet. It answers the kit (`openAddWallet`,
 * `openVerify`, `activateWallet`) and the wallet app switching accounts on
 * its own.
 */
export function WalletPickerProvider({
  children,
  thread,
}: {
  children: ReactNode;
  thread?: string;
}) {
  const kit = useAomiWalletKit();
  const [sheet, dispatch] = useReducer(sheetReducer, CLOSED_SHEET);
  const channel = useSheetChannel();
  // One frame-local click. Never persist or recover consent from a URL or transcript.
  const attempt = useRef(0);
  const [afterLogin, setAfterLogin] = useState<(id: string) => void>();
  const [takeLogin, setTakeLogin] =
    useState<WalletPickerContextValue["takeLogin"]>();
  const flow = useSheetFlow(kit, sheet, dispatch, afterLogin);
  const guestId = kit.accountGuest ? kit.accountGuestUserId : undefined;
  const ownerId = kit.accountUser?.id;
  const previous = useRef({ guestId, ownerId });
  useLayoutEffect(() => {
    if (kit.accountStatus !== "ready") return;
    const before = previous.current;
    if (
      (before.ownerId && before.ownerId !== ownerId) ||
      (before.guestId && !ownerId && before.guestId !== guestId)
    )
      attempt.current++;
    previous.current = { guestId, ownerId };
  }, [guestId, ownerId, kit.accountStatus]);
  useLayoutEffect(
    () => () => {
      attempt.current++;
    },
    [thread],
  );

  const clearLogin = useCallback(() => {
    attempt.current++;
    setAfterLogin(undefined);
    setTakeLogin(undefined);
    if (channel) channel.providerLogin = undefined;
  }, [channel]);
  const [purpose, setPurpose] = useState<SheetPurpose>();
  const openPicker = useCallback(
    (options?: OpenOptions) => {
      clearLogin();
      const key = options?.continueKey;
      if (
        key &&
        thread &&
        guestId &&
        !ownerId &&
        kit.accountStatus === "ready"
      ) {
        const click = attempt.current;
        const expires = Date.now() + 5 * 60_000;
        setAfterLogin(() => (userId: string) => {
          if (attempt.current !== click || Date.now() >= expires) return;
          setTakeLogin(() => (expected: string, owner: string) => {
            if (attempt.current !== click) return false;
            attempt.current++;
            return expected === key && owner === userId && Date.now() < expires;
          });
        });
      }
      setPurpose(options?.purpose);
      flow.open(options?.chooseSignIn ? "choose" : undefined);
    },
    [clearLogin, flow, guestId, ownerId, kit.accountStatus, thread],
  );

  useEffect(() => {
    if (!channel) return;
    return channel.subscribe((request) => {
      clearLogin();
      flow.handleRequest(request);
    });
  }, [channel, clearLogin, flow.handleRequest]);
  const isOpen = sheet.step !== "closed";
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !isOpen) {
      channel?.closed();
      setPurpose(undefined);
      setAfterLogin(undefined);
    }
    wasOpen.current = isOpen;
  }, [channel, isOpen]);
  useEffect(() => {
    const open = () => openPicker();
    window.addEventListener(OPEN_WALLET_PICKER_EVENT, open);
    return () => window.removeEventListener(OPEN_WALLET_PICKER_EVENT, open);
  }, [openPicker]);
  useWalletAppSwitch(kit, flow.handleAppSwitch);

  const value = useMemo<WalletPickerContextValue>(
    () => ({
      open: sheet.step !== "closed",
      openPicker,
      takeLogin,
      purpose,
      closePicker: flow.close,
      sheet,
      flow,
    }),
    [flow, openPicker, purpose, sheet, takeLogin],
  );

  return (
    <WalletPickerContext.Provider value={value}>
      {children}
    </WalletPickerContext.Provider>
  );
}

export function useWalletPicker(): WalletPickerContextValue {
  const context = useContext(WalletPickerContext);
  if (!context) {
    throw new Error("useWalletPicker must be used within WalletPickerProvider");
  }
  return context;
}
