import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useRegistryToken } from "./tokens";

const searchTokens = vi.hoisted(() => vi.fn());
vi.mock("@/account/transport", () => ({
  useAomi: () => ({ raw: { searchTokens } }),
}));
vi.mock("@/lib/widget-storage", () => ({ useHostAsset: () => "/" }));
vi.mock("@aomi-labs/react", () => ({ useAomiDisplayCache: () => null }));

afterEach(cleanup);

it("shares an in-flight public icon lookup across picker remounts", async () => {
  let finish!: (value: unknown) => void;
  searchTokens.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const lookup = () => useRegistryToken("ETH");
  renderHook(lookup).unmount();
  const next = renderHook(lookup);
  finish({
    results: [
      {
        symbol: "ETH",
        name: "Ether",
        icon: "token:eth",
        deployments: [
          {
            chain: "eip155:1",
            address: "0x0000000000000000000000000000000000000000",
          },
        ],
      },
    ],
  });
  await waitFor(() => expect(next.result.current?.icon).toBe("token:eth"));
  expect(searchTokens).toHaveBeenCalledTimes(1);
});
