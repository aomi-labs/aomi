import { describe, expect, it } from "vitest";
import { planEvmAccountDisconnect } from "./disconnect-plan";

const connections = [
  {
    connectorId: "privy",
    connectorName: "Privy",
    address: "0xAAA" as const,
    chainId: 1,
  },
  {
    connectorId: "mm",
    connectorName: "MetaMask",
    address: "0xAAA" as const,
    chainId: 1,
  },
  {
    connectorId: "rabby",
    connectorName: "Rabby",
    address: "0xBBB" as const,
    chainId: 1,
  },
];

describe("planEvmAccountDisconnect", () => {
  it("disconnects only the managed provider connector when a same-address external wallet remains", () => {
    const plan = planEvmAccountDisconnect({
      target: {
        id: "privy",
        address: "0xAAA",
        walletKind: "embedded",
        connectorIds: ["privy", "mm"],
      },
      connections,
    });

    expect([...plan.connectorIds]).toEqual(["privy"]);
    expect(plan.isProviderOwnedAccount).toBe(true);
    expect(plan.sameAddressConnectionsRemain).toBe(true);
    expect(plan.shouldMarkDroppedAddress).toBe(false);
  });

  it("keeps provider detach out of the dropped external address list", () => {
    const plan = planEvmAccountDisconnect({
      target: {
        id: "privy",
        address: "0xAAA",
        walletKind: "embedded",
        connectorIds: ["privy"],
      },
      connections: [connections[0], connections[2]],
    });

    expect([...plan.connectorIds]).toEqual(["privy"]);
    expect(plan.sameAddressConnectionsRemain).toBe(false);
    expect(plan.shouldMarkDroppedAddress).toBe(false);
  });

  it("keeps existing grouped-address behavior for external wallet rows", () => {
    const plan = planEvmAccountDisconnect({
      target: {
        id: "mm",
        address: "0xAAA",
        connectorIds: ["privy", "mm"],
      },
      connections,
    });

    expect([...plan.connectorIds]).toEqual(["privy", "mm"]);
    expect(plan.isProviderOwnedAccount).toBe(false);
    expect(plan.sameAddressConnectionsRemain).toBe(false);
    expect(plan.shouldMarkDroppedAddress).toBe(true);
  });
});
