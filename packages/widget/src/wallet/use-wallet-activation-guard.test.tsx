import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { AomiRuntimeApiProvider, ExtUserProvider } from "@aomi-labs/react";
import type { AomiWalletKit } from "@/wallet/types";
import {
  AOMI_BOOTING_WALLET_KIT,
  AomiWalletKitContextProvider,
} from "@/wallet/context";
import { useWalletActivationGuard } from "./use-wallet-activation-guard";

type Runtime = NonNullable<
  ComponentProps<typeof AomiRuntimeApiProvider>["value"]
>;

const guest: Partial<AomiWalletKit> = {
  accountStatus: "ready",
  accountGuest: true,
};
const user: Partial<AomiWalletKit> = {
  accountStatus: "ready",
  accountUser: { id: "owner" },
};

it.each([
  ["a guest's question", guest, ["user_input"], [], true],
  [
    "a guest the account read hasn't named yet",
    { accountStatus: "ready" },
    ["user_input"],
    [],
    true,
  ],
  ["a guest's answer on its way", guest, ["user_input"], ["0"], true],
  [
    "an account still loading",
    { accountStatus: "loading" },
    ["user_input"],
    [],
    false,
  ],
  ["a signed-in account's question", user, ["user_input"], [], false],
  ["a guest's signature", guest, ["sign_evm"], [], false],
  ["a guest's transaction", guest, ["execute_evm"], [], false],
  [
    "a guest's question beside a transaction",
    guest,
    ["user_input", "execute_evm"],
    [],
    false,
  ],
  [
    "a guest's question while a signature is sent",
    guest,
    ["user_input"],
    ["signed"],
    false,
  ],
  ["a guest's signature being sent", guest, [], ["signed"], false],
  ["a signed-in account's transaction", user, ["execute_evm"], [], false],
  ["nothing open", user, [], [], true],
] as const)("decides on %s", (_, kit, actions, attempts, allowed) => {
  const showNotification = vi.fn();
  const runtime = {
    pendingActions: actions.map((type, id) => ({
      id: String(id),
      request: { type },
    })),
    actionAttempts: new Map(attempts.map((id) => [id, {}])),
    hasBlockingActions: actions.length + attempts.length > 0,
    showNotification,
  } as unknown as Runtime;
  const { result } = renderHook(useWalletActivationGuard, {
    wrapper: ({ children }) => (
      <ExtUserProvider>
        <AomiWalletKitContextProvider
          value={{ ...AOMI_BOOTING_WALLET_KIT, ...kit }}
        >
          <AomiRuntimeApiProvider value={runtime}>
            {children}
          </AomiRuntimeApiProvider>
        </AomiWalletKitContextProvider>
      </ExtUserProvider>
    ),
  });
  expect(result.current()).toBe(allowed);
  expect(showNotification).toHaveBeenCalledTimes(allowed ? 0 : 1);
});
