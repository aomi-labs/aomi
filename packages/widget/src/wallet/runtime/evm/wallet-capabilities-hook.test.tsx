import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("wagmi", () => ({
  useConfig: () => ({}),
  useConnections: () => [],
  useWalletClient: () => ({}),
}));
vi.mock("wagmi/actions", () => ({
  getWalletClient: vi.fn(),
  getConnectorClient: vi.fn(async () => ({ request: fixture.request })),
  sendCalls: vi.fn(async () => ({ id: "0xid" })),
  waitForCallsStatus: vi.fn(async () => {
    throw Object.assign(new Error("User rejected"), { code: 4001 });
  }),
}));

import { useSendCallsSyncExecutor, useWalletCapabilities } from "./wagmi-hooks";

const account = "0xda65d415cc9d5ddc2a08bdffc996750755fc3cf0" as const;
const connector = {
  id: "io.metamask",
  name: "MetaMask",
  type: "injected",
  uid: "mm-1",
} as never;
const ready = { "0x2105": { atomic: { status: "ready" } } };

function mount(uid = "mm-1") {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    () =>
      useWalletCapabilities({
        account,
        connector: { ...(connector as object), uid } as never,
        chainId: 8453,
        chainIds: [8453],
      }),
    { wrapper },
  );
}

describe("useWalletCapabilities", () => {
  beforeEach(() => fixture.request.mockReset());

  it("probes the connector provider and reports ready as batchable", async () => {
    fixture.request.mockResolvedValue(ready);
    const { result } = mount("mm-ok");
    await waitFor(() =>
      expect(result.current.capabilities?.["8453"]?.atomic?.status).toBe(
        "supported",
      ),
    );
    expect(fixture.request).toHaveBeenCalledWith({
      method: "wallet_getCapabilities",
      params: [account, ["0x2105"]],
    });
  });

  it("probes MetaMask after the same injected connector was Rabby", async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    fixture.request.mockResolvedValue(ready);
    const { result, rerender } = renderHook(
      (walletName: string) =>
        useWalletCapabilities({
          account,
          connector: {
            uid: "injected",
            id: "injected",
            type: "injected",
            name: "Injected",
          } as never,
          walletName,
          chainId: 8453,
        }),
      { wrapper, initialProps: "Rabby" },
    );
    expect(fixture.request).not.toHaveBeenCalled();
    rerender("MetaMask");
    await waitFor(() =>
      expect(result.current.capabilities?.["8453"]?.atomic?.status).toBe(
        "supported",
      ),
    );
    rerender("Rabby");
    expect(result.current.capabilities).toBeUndefined();
  });

  it("refreshes a prior negative answer on return from MetaMask", async () => {
    fixture.request
      .mockRejectedValueOnce({ code: -32601 })
      .mockResolvedValue(ready);
    const { result } = mount();
    await waitFor(() => expect(result.current.capabilities).toEqual({}));
    window.dispatchEvent(new Event("focus"));
    await waitFor(() =>
      expect(result.current.capabilities?.["8453"]?.atomic?.status).toBe(
        "supported",
      ),
    );
  });
});

describe("useSendCallsSyncExecutor", () => {
  it("marks any failure after the wallet answered a call id as accepted", async () => {
    const send = renderHook(() => useSendCallsSyncExecutor()).result.current;
    const onAccepted = vi.fn();
    const error = await send({ calls: [], onAccepted }).catch(
      (e: unknown) => e,
    );
    expect(onAccepted).toHaveBeenCalledWith("0xid");
    expect(error).toMatchObject({ callsId: "0xid", cause: { code: 4001 } });
    expect(error).not.toHaveProperty("code");
  });
});
