import { describe, expect, it, vi } from "vitest";
import type { Aomi, AomiPackage } from "@aomi-labs/client";
import { MentionAutocomplete, mentionCatalog } from "./mentions";

const row = (extra: Partial<AomiPackage>) =>
  ({
    package_id: 1,
    id: "aomi/defillama",
    display_name: "DefiLlama",
    description: "Token prices and TVL",
    skills: [],
    enabled: true,
    ...extra,
  }) as AomiPackage;

function client(
  list: (options?: { threadId?: string }) => Promise<unknown>,
  mode: "guest" | "account" = "account",
  publicPackages: unknown = { packages: [] },
) {
  return {
    auth: { mode },
    raw: {
      getPublicCatalog: async (kind: string) =>
        kind === "packages" ? publicPackages : { skills: [] },
    },
    account: { packages: { list }, wallets: { list: async () => [] } },
  } as unknown as Aomi;
}

describe("mentionCatalog", () => {
  it("lists the thread's packages that are on", async () => {
    const list = vi.fn(async () => ({
      agent: { id: "aomi/main", display_name: "Aomi" },
      packages: [
        row({}),
        row({ package_id: 2, id: "acme/off", enabled: false }),
      ],
    }));
    const items = await mentionCatalog(client(list), "thread-1");
    expect(list).toHaveBeenCalledWith({ threadId: "thread-1" });
    expect(items.find((item) => item.kind === "package")?.packageEnabled).toBe(
      true,
    );
    expect(
      items.filter((item) => item.kind === "package").map((item) => item.id),
    ).toEqual(["aomi/defillama"]);
  });

  it("draws and inserts nothing a terminal acts on", async () => {
    const list = async () => ({
      packages: [
        row({ display_name: "De\u001b[2KFi", description: "\u202ex" }),
      ],
    });
    const items = await mentionCatalog(client(list), "thread-1");
    const { label, description } = items.find(
      (item) => item.kind === "package",
    )!;
    expect(`${label}${description}`).not.toMatch(/[\u001b\u202e]/);
  });

  it("reads aomi/main's packages before the thread is stored", async () => {
    const list = vi.fn(async (options?: { threadId?: string }) => {
      if (options?.threadId) throw new Error("session_not_found");
      return {
        agent: { id: "aomi/main", display_name: "Aomi" },
        packages: [row({})],
      };
    });
    const items = await mentionCatalog(client(list), "new-thread");
    expect(items.some((item) => item.id === "aomi/defillama")).toBe(true);
  });

  it("offers the agents it is given first, with their task target", async () => {
    const catalog = async () => ({ packages: [row({})] });
    const items = await mentionCatalog(client(catalog), "t", [
      {
        agent_id: 4,
        agent: "acme/prices",
        display_name: "Prices",
        metadata: {},
      },
    ]);
    expect(items[0]).toMatchObject({
      kind: "agent",
      id: "agent:acme/prices",
      agentName: "acme/prices",
    });
  });

  it("gives a guest the public catalog, never the account read", async () => {
    const list = vi.fn();
    const items = await mentionCatalog(
      client(list, "guest", {
        packages: [{ id: "aomi/jupiter", display_name: "Jupiter", skills: [] }],
      }),
      "thread-1",
    );
    expect(list).not.toHaveBeenCalled();
    expect(
      items.find((item) => item.kind === "package")?.packageEnabled,
    ).toBeUndefined();
    expect(
      items.filter((item) => item.kind === "package").map((item) => item.id),
    ).toEqual(["aomi/jupiter"]);
  });

  it("offers a package under Packages and sends its id on the hint line", async () => {
    const items = [
      {
        kind: "package" as const,
        packageEnabled: true,
        id: "aomi/defillama",
        label: "DefiLlama",
        description: "Token prices and TVL",
        searchText: "aomi/defillama",
      },
    ];
    const mentions = new MentionAutocomplete([], () => items);
    const found = await mentions.getSuggestions(["price @defi"], 0, 11, {
      signal: new AbortController().signal,
    });
    expect(found?.items).toEqual([
      {
        value: "package:aomi/defillama",
        label: "@DefiLlama",
        description: "Package · Token prices and TVL",
      },
    ]);
    const applied = mentions.applyCompletion(
      ["price @defi"],
      0,
      11,
      found!.items[0]!,
      found!.prefix,
    );
    expect(applied.lines).toEqual(["price @DefiLlama "]);
    const turn = mentions.take("price @DefiLlama of ETH");
    expect(turn.packages).toEqual(["aomi/defillama"]);
    expect(mentions.take("price @DefiLlama of ETH").packages).toBeUndefined();
    mentions.applyCompletion(
      ["price @defi"],
      0,
      11,
      found!.items[0]!,
      found!.prefix,
    );
    items.length = 0;
    expect(mentions.take("price @DefiLlama").packages).toBeUndefined();
    expect(turn.message).not.toContain("activate it");
    expect(turn.message).toContain("Preferred package ids: aomi/defillama.");
  });
});
