// @vitest-environment node

import { http } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setAccountDiagnosticObserver } from "../observability";
import { verifySiweMessage } from "./siwe";

describe("SIWE diagnostics", () => {
  afterEach(() => setAccountDiagnosticObserver(undefined));

  it("preserves bounded mismatch context without the message or signature", async () => {
    const observer = vi.fn();
    setAccountDiagnosticObserver(observer);

    await expect(
      verifySiweMessage({
        message: "example.com wants you to sign in",
        signature: "0x00",
        address: "0x1111111111111111111111111111111111111111",
      }),
    ).resolves.toBe(false);

    expect(observer).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "siwe.signature_mismatch",
        attributes: expect.objectContaining({
          reason: "missing_chain",
          expected_address: "0x1111…1111",
          recovered_address: null,
          chain_id: null,
        }),
        context: {
          routeFamily: "/api/auth/[...all]",
          operation: "account.siwe_verify",
          method: "POST",
        },
        response: { status: 401, error: "invalid_siwe_signature" },
      }),
    );
    const attributes = observer.mock.calls[0]?.[0]?.attributes;
    expect(attributes).not.toHaveProperty("message");
    expect(attributes).not.toHaveProperty("signature");
  });
});

vi.mock("viem", async (importOriginal) => {
  const viem = await importOriginal<typeof import("viem")>();
  return {
    ...viem,
    http: vi.fn(viem.http),
    createPublicClient: () => ({ verifyMessage: async () => true }),
  };
});

describe("smart-account SIWE routing", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    [43114, "AVALANCHE_RPC_URL", "https://avax-mainnet.g.alchemy.com/v2/test"],
    [56, "BSC_RPC_URL", "https://bnb-mainnet.g.alchemy.com/v2/test"],
    [999, "HYPEREVM_RPC_URL", "http://localhost:8545/999"],
  ] as const)("checks signatures on chain %i", async (chainId, env, url) => {
    vi.stubEnv("ALCHEMY_API_KEY", "test");
    vi.stubEnv(env, chainId === 999 ? url : "");
    await expect(
      verifySiweMessage({
        message: `example.com wants you to sign in\nChain ID: ${chainId}`,
        signature: "0x00",
        address: "0x1111111111111111111111111111111111111111",
      }),
    ).resolves.toBe(true);
    expect(http).toHaveBeenLastCalledWith(url, expect.any(Object));
  });
});
