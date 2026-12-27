import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { createRef, forwardRef, useImperativeHandle } from "react";

import { ExtUserProvider, UserState, useUser } from "./ext-user-context";

type Handle = ReturnType<typeof useUser>;

const Harness = forwardRef<Handle>((_, ref) => {
  const api = useUser();
  useImperativeHandle(ref, () => api, [api]);
  return null;
});
Harness.displayName = "Harness";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderHarness() {
  const ref = createRef<Handle>();
  render(
    <ExtUserProvider>
      <Harness ref={ref} />
    </ExtUserProvider>,
  );
  return ref;
}

describe("ExtUserProvider device time", () => {
  function device() {
    const ref = createRef<Handle>();
    render(
      <ExtUserProvider includeDeviceTimeZone>
        <ExtUserProvider>
          <Harness ref={ref} />
        </ExtUserProvider>
      </ExtUserProvider>,
    );
    return ref;
  }

  it("only sends an opted-in browser zone without saving it as a preference", () => {
    const options = Intl.DateTimeFormat().resolvedOptions();
    const clock = vi
      .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
      .mockReturnValue({ ...options, timeZone: "Europe/Dublin" });
    expect(renderHarness().current!.getUserState().ext).toBeUndefined();
    const ref = device();
    const first = ref.current!.getUserState();
    expect(first.ext).toEqual({ device_tz: "Europe/Dublin" });
    expect(first.preferences).toBeUndefined();
    expect(ref.current!.user.ext).toBeUndefined();
    act(() =>
      ref.current!.setUser({ evm: { address: "0xAlice" }, ext: { key: 1 } }),
    );
    act(() => ref.current!.setUser({ connection: { is_connected: false } }));
    clock.mockReturnValue({ ...options, timeZone: "Asia/Tokyo" });
    expect(ref.current!.getUserState().ext).toEqual({
      key: 1,
      device_tz: "Asia/Tokyo",
    });
    expect(first.ext).toEqual({ device_tz: "Europe/Dublin" });
  });

  it("respects host choices and tolerates missing browser information", () => {
    const ref = device();
    const clock = vi
      .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
      .mockImplementation(() => {
        throw new Error("unavailable");
      });
    expect(ref.current!.getUserState().ext).toBeUndefined();
    clock.mockRestore();
    act(() =>
      ref.current!.setUser({ preferences: { schedule: { tz: "UTC" } } }),
    );
    expect(ref.current!.getUserState().ext).toBeUndefined();
    act(() =>
      ref.current!.setUser({ preferences: { schedule: { tz: null } } }),
    );
    expect(ref.current!.getUserState().ext).toBeUndefined();
    const other = device();
    act(() => other.current!.setUser({ ext: { device_tz: "UTC" } }));
    expect(other.current!.getUserState().ext?.device_tz).toBe("UTC");
  });
});

describe("ExtUserProvider.setUser", () => {
  it("keeps a selected transaction account across a connection-less identity refresh", () => {
    const ref = renderHarness();
    act(() => ref.current!.setUser({ connection: { is_connected: false } }));
    act(() =>
      ref.current!.setUser({
        svm: { address: "Agent", broadcaster: "hosted" },
      }),
    );
    // A refresh that carries no is_connected must not wipe the selection.
    act(() =>
      ref.current!.setUser({
        connection: { provider: null, auth_method: null },
        evm: { chain_id: 1 },
      }),
    );
    expect(ref.current!.user.svm).toEqual({
      address: "Agent",
      broadcaster: "hosted",
    });
    // An explicit disconnect still does.
    act(() => ref.current!.setUser({ connection: { is_connected: false } }));
    expect(ref.current!.user.svm).toBeUndefined();
  });

  it("clears previous submitters on EVM and case-sensitive SVM wallet switches", () => {
    const ref = renderHarness();
    act(() =>
      ref.current!.setUser({
        evm: { address: "0xAlice", broadcaster: "hosted" },
        svm: { address: "AbC", broadcaster: "venue" },
      }),
    );
    act(() =>
      ref.current!.setUser({
        evm: { address: "0xBob" },
        svm: { address: "abc" },
      }),
    );
    expect(ref.current!.user.evm?.broadcaster).toBeUndefined();
    expect(ref.current!.user.svm?.broadcaster).toBeUndefined();
    act(() =>
      ref.current!.setUser({
        evm: { address: "0xAgent", broadcaster: "hosted" },
      }),
    );
    expect(ref.current!.user.evm?.broadcaster).toBe("hosted");
    act(() => ref.current!.setUser({ evm: { broadcaster: undefined } }));
    expect(ref.current!.user.evm?.broadcaster).toBeUndefined();
  });

  it("keeps this device's wallet pick and presence across a disconnect", () => {
    const ref = renderHarness();
    act(() =>
      ref.current!.setUser({
        connection: { is_connected: true },
        evm: { address: "0x1111111111111111111111111111111111111111" },
        wallet_pick: { evm: "w_12", svm: null },
        wallet_presence: ["w_4"],
      }),
    );
    act(() => ref.current!.setUser({ connection: { is_connected: false } }));
    expect(ref.current!.user.evm?.address).toBeUndefined();
    expect(ref.current!.user.wallet_pick).toEqual({ evm: "w_12", svm: null });
    expect(ref.current!.user.wallet_presence).toEqual(["w_4"]);
    act(() => ref.current!.setUser({ wallet_presence: [] }));
    expect(ref.current!.user.wallet_presence).toEqual([]);
  });

  it("wipes wallet identity and rejects runtime pending state on disconnect", () => {
    const ref = renderHarness();

    act(() => {
      ref.current!.setUser({
        connection: {
          is_connected: true,
          provider: "baseAccount",
          auth_method: "wagmi",
        },
        evm: {
          address: "0x1111111111111111111111111111111111111111",
          chain_id: 8453,
          ens_name: "alice.eth",
        },
        svm: { address: "Bv9..." },
      });
    });

    act(() => {
      ref.current!.setUser({ connection: { is_connected: false } });
    });

    const u = ref.current!.user;
    expect(UserState.isConnected(u)).toBe(false);
    expect(u.evm).toEqual({ chain_id: 8453 });
    expect(u.svm).toBeUndefined();
    expect(u).not.toHaveProperty("pending");
    expect(UserState.provider(u)).toBeUndefined();
    expect(UserState.authMethod(u)).toBeUndefined();
  });

  it("clears address-scoped fields and rejects pending state during an address transition", () => {
    const ref = renderHarness();

    act(() => {
      ref.current!.setUser({
        connection: { is_connected: true, provider: "privy" },
        evm: {
          address: "0x1111111111111111111111111111111111111111",
          chain_id: 8453,
          ens_name: "alice.eth",
        },
      });
    });

    act(() => {
      ref.current!.setUser({
        evm: { address: "0x4444444444444444444444444444444444444444" },
      });
    });

    const u = ref.current!.user;
    expect(UserState.address(u)).toBe(
      "0x4444444444444444444444444444444444444444",
    );
    // Identity-static fields persist across the in-place switch.
    expect(UserState.provider(u)).toBe("privy");
    expect(UserState.chainId(u)).toBe(8453);
    // ens belonged to the prior address and is cleared on the switch.
    expect(UserState.ensName(u)).toBeUndefined();
    expect(u).not.toHaveProperty("pending");
  });

  it("preserves identity fields when the same address re-sets (case-insensitive)", () => {
    const ref = renderHarness();

    act(() => {
      ref.current!.setUser({
        connection: { is_connected: true, provider: "privy" },
        evm: {
          address: "0x1111111111111111111111111111111111111111",
          chain_id: 8453,
        },
      });
    });

    act(() => {
      ref.current!.setUser({
        evm: {
          address: "0x1111111111111111111111111111111111111111".toUpperCase(),
        },
      });
    });

    const u = ref.current!.user;
    expect(UserState.chainId(u)).toBe(8453);
    expect(UserState.provider(u)).toBe("privy");
  });
});
