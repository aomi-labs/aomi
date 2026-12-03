import { describe, expect, it } from "vitest";
import { AccountGraphApiError } from "./account/graph";
import { AomiError } from "./api-error";
import {
  addedScope,
  asksConsent,
  capabilityLines,
  consentConflict,
  packageReview,
  signatureLines,
  unreadableScope,
} from "./package-capabilities";
import type { AomiPackage, AomiPackageCapabilities } from "./types";

const none: AomiPackageCapabilities = {
  hash: "sha256:diff",
  sites: [],
  chains: [],
  transactions: [],
  signatures: [],
  secrets: [],
};

const row = (more: Partial<AomiPackage> = {}): AomiPackage =>
  ({
    package_id: 7,
    id: "acme/quotes",
    display_name: "Quotes",
    slots: [],
    chains: ["base"],
    prepares: [],
    enabled: true,
    reason: "chosen_on",
    needs_consent: true,
    readable: true,
    live: { release: 4, digest: "d", version: "1.1.0" },
    capabilities: { ...none, hash: "sha256:live" },
    consent: { id: 17, release: 3, version: "1.0.0", accepted_at: "today" },
    envelope: { hash: "e", hosts: [], transactions: [], signatures: [] },
    ...more,
  }) as AomiPackage;

/** What the re-consent prompt says when the release adds only `added`. */
const additions = (added: Partial<AomiPackageCapabilities>) =>
  capabilityLines(
    addedScope(row({ new_capabilities: { ...none, ...added } }))!,
  );

describe("capabilityLines", () => {
  it("names each site a slot goes to and how, when a slot is the only change", () => {
    expect(
      additions({
        secrets: [
          {
            name: "QUOTES_KEY",
            owner: "person",
            use: { header: "x-api-key" },
            hosts: ["api.quotes.dev", "pro.quotes.dev"],
          },
        ],
      }),
    ).toEqual([
      "Sends your QUOTES_KEY key to api.quotes.dev, pro.quotes.dev in the x-api-key header",
    ]);
  });

  it("says what each kind of slot lets the package do with the key", () => {
    const slot = { name: "K", owner: "builder" as const, hosts: ["a.dev"] };
    expect(
      additions({
        secrets: [
          { ...slot, use: { query: "key" } },
          { ...slot, owner: "person", use: { hmac: "base64" } },
          { ...slot, use: { reveal: true } },
        ],
      }),
    ).toEqual([
      "Sends the publisher's K key to a.dev in the key query parameter",
      "Lets the package sign any bytes with your K key (HMAC, base64 key), with no check on where they go",
      "Gives the package the publisher's K key, to send to any site it calls",
    ]);
  });

  it("tells a format-only change apart: a header template that carries the key sends it", () => {
    const header = (use: { header: string; format?: string | null }) =>
      additions({
        secrets: [{ name: "K", owner: "person", use, hosts: ["a.dev"] }],
      });
    expect(header({ header: "x-client", format: "web" })).toEqual([
      'Sets the x-client header to "web" on calls to a.dev, without your K key',
    ]);
    expect(header({ header: "x-client", format: "web {}" })).toEqual([
      'Sends your K key to a.dev in the x-client header as "web <K>"',
    ]);
    expect(header({ header: "x-client", format: null })).toEqual([
      "Sends your K key to a.dev in the x-client header",
    ]);
    expect(header({ header: "x-client" })).toEqual([
      "Sends your K key to a.dev in the x-client header",
    ]);
    // An empty template sends an empty header, not the key.
    expect(header({ header: "x-client", format: "" })).toEqual([
      'Sets the x-client header to "" on calls to a.dev, without your K key',
    ]);
    const hmac = (encoding: "utf8" | "base64") =>
      additions({
        secrets: [
          { name: "K", owner: "person", use: { hmac: encoding }, hosts: [] },
        ],
      });
    expect(hmac("utf8")).not.toEqual(hmac("base64"));
  });

  it("names the primary type, domain, chain and contract when a typed-data domain is the only change", () => {
    expect(
      additions({
        signatures: [
          {
            kind: "evm-typed-data",
            chains: ["base", "ethereum"],
            contracts: ["0xabc"],
            domains: [
              {
                chain_id: 8453,
                verifying_contract: "0xabc",
                name: "Seaport",
                version: "1.6",
              },
              { chain_id: 1, name: "Seaport" },
            ],
            primary_types: ["OrderComponents"],
          },
        ],
      }),
    ).toEqual([
      'Asks you to sign "OrderComponents" for "Seaport" on Base at "0xabc" (version "1.6")',
      'Asks you to sign "OrderComponents" for "Seaport" on Ethereum (any version)',
    ]);
  });

  it("names EVM and Solana messages apart", () => {
    const message = { chains: [], contracts: [], primary_types: [] };
    expect(
      additions({
        signatures: [
          { ...message, kind: "evm-message", domains: [{ chain_id: 8453 }] },
          { ...message, kind: "svm-message", domains: [] },
          { ...message, kind: "evm-typed-data", domains: [] },
        ],
      }),
    ).toEqual([
      "Asks you to sign an EVM message for any name on Base (any version)",
      "Asks you to sign a Solana message",
      "Asks you to sign typed data",
    ]);
  });
});

describe("signatureLines", () => {
  it("tells a version-only change apart, with or without a name", () => {
    const signs = (version?: string) =>
      additions({
        signatures: [
          {
            kind: "evm-typed-data",
            chains: ["base"],
            contracts: ["0xabc"],
            domains: [{ chain_id: 8453, verifying_contract: "0xabc", version }],
            primary_types: ["Permit"],
          },
        ],
      });
    expect(signs("1")).toEqual([
      'Asks you to sign "Permit" for any name on Base at "0xabc" (version "1")',
    ]);
    expect(signs("2")).toEqual([
      'Asks you to sign "Permit" for any name on Base at "0xabc" (version "2")',
    ]);
    expect(signs()).toEqual([
      'Asks you to sign "Permit" for any name on Base at "0xabc" (any version)',
    ]);
  });

  it("says an empty version binds exactly, and an omitted one binds per domain", () => {
    const signs = (version?: string, chain_id?: number) =>
      signatureLines([
        {
          kind: "evm-typed-data",
          chains: [],
          contracts: ["0xabc"],
          domains: [{ chain_id, verifying_contract: "0xabc", version }],
          primary_types: ["Permit"],
        },
      ]);
    expect(signs("", 8453)).toEqual([
      'Asks you to sign "Permit" for any name on Base at "0xabc" (empty version)',
    ]);
    expect(signs(undefined, 8453)).toEqual([
      'Asks you to sign "Permit" for any name on Base at "0xabc" (any version)',
    ]);
    // Without a chain the host matches the domain exactly: no version field.
    expect(signs()).toEqual([
      'Asks you to sign "Permit" with no name at "0xabc" (no version)',
    ]);
    expect(signs("")).toEqual([
      'Asks you to sign "Permit" with no name at "0xabc" (empty version)',
    ]);
  });
  it("says an empty name binds exactly, and an omitted one binds per domain", () => {
    const signs = (name?: string, chain_id?: number) =>
      signatureLines([
        {
          kind: "evm-typed-data",
          chains: [],
          contracts: ["0xabc"],
          domains: [
            { chain_id, verifying_contract: "0xabc", name, version: "1" },
          ],
          primary_types: ["Permit"],
        },
      ]);
    expect(signs("", 8453)).toEqual([
      'Asks you to sign "Permit" for an empty name on Base at "0xabc" (version "1")',
    ]);
    expect(signs(undefined, 8453)).toEqual([
      'Asks you to sign "Permit" for any name on Base at "0xabc" (version "1")',
    ]);
    // Without a chain the host matches the domain exactly: no name field.
    expect(signs()).toEqual([
      'Asks you to sign "Permit" with no name at "0xabc" (version "1")',
    ]);
    expect(signs("")).toEqual([
      'Asks you to sign "Permit" for an empty name at "0xabc" (version "1")',
    ]);
  });
  it("quotes every literal, so none reads as an omitted or empty one", () => {
    const line = (
      domain: Record<string, unknown>,
      primary_types = ["Permit"],
    ) =>
      signatureLines([
        {
          kind: "evm-typed-data",
          chains: [],
          contracts: [],
          domains: [domain],
          primary_types,
        },
      ])[0];
    const base = { chain_id: 8453, verifying_contract: "0xabc", version: "1" };
    expect(line({ ...base, name: "any name" })).toBe(
      'Asks you to sign "Permit" for "any name" on Base at "0xabc" (version "1")',
    );
    expect(line({ ...base, name: "any name" })).not.toBe(line(base));
    expect(line({ ...base, name: "an empty name" })).not.toBe(
      line({ ...base, name: "" }),
    );
    expect(line({ verifying_contract: "0xabc", name: "no name" })).not.toBe(
      line({ verifying_contract: "0xabc" }),
    );
    expect(line({ ...base, version: "" })).not.toBe(
      line({ ...base, version: "empty" }),
    );
    // A quote inside a literal is escaped, so it can't close the quotes.
    expect(line({ ...base, name: 'A" or "B' })).toContain('for "A\\" or \\"B"');
    expect(line(base, ["typed data"])).not.toBe(line(base, []));
  });
});

describe("packageReview", () => {
  it("names the consent a reviewed delta adds to, and none for a full review", () => {
    expect(packageReview(row({ new_capabilities: none })).accept).toEqual({
      release: 4,
      capabilities: "sha256:live",
      baseline: 17,
    });
    expect(packageReview(row({ new_capabilities: null })).accept).toEqual({
      release: 4,
      capabilities: "sha256:live",
    });
  });

  it("can't be confirmed when what it shows does not read whole", () => {
    const partial = { ...none, secrets: undefined } as never;
    const slot = { name: "K", owner: "person", hosts: ["a.dev"] };
    for (const shown of [
      row({ readable: false }),
      // Only an explicit `readable: true` reads: a GET row, mutation result or
      // fresh 409 row without the flag can't be confirmed.
      row({ readable: undefined }),
      row({ capabilities: partial }),
      row({
        capabilities: { ...none, secrets: [{ ...slot, use: {} }] } as never,
      }),
      row({ new_capabilities: partial }),
      row({
        new_capabilities: none,
        consent: { ...row().consent!, id: undefined },
      }),
      row({ live: { release: null, digest: "d" } }),
    ])
      expect(packageReview(shown)).toEqual({ unreadable: unreadableScope });
  });

  it("shows only the validated scope the hash covers, never the row's own lists", () => {
    const capabilities = { ...none, hash: "sha256:live", chains: ["base"] };
    const full = packageReview(
      row({
        chains: [],
        prepares: ["svm"],
        new_capabilities: null,
        capabilities,
      }),
    );
    expect(full.scope).toMatchObject({ chains: ["base"], prepares: [] });
    // A delta names only chains the hashed capabilities do.
    const delta = packageReview(
      row({
        chains: [],
        capabilities: { ...capabilities, chains: ["base", "solana:devnet"] },
        new_capabilities: { ...none, chains: ["solana:devnet", "arbitrum"] },
      }),
    );
    expect(delta.scope?.chains).toEqual(["solana:devnet"]);
  });
});

describe("asksConsent", () => {
  it("asks only for an unverified row the host says needs consent", () => {
    expect(asksConsent(row())).toBe(true);
    // An agent default running the agent's older release asks nothing.
    expect(asksConsent(row({ needs_consent: false }))).toBe(false);
    expect(asksConsent(row({ verified: true }))).toBe(false);
  });
});

describe("consentConflict", () => {
  const refusal = (code: string, body: unknown) =>
    new AccountGraphApiError(409, { error: code, ...(body as object) }, "");

  it("reviews only the fresh row a refusal carries", () => {
    const fresh = row({
      chains: ["base", "ethereum"],
      live: { release: 5, digest: "f" },
    });
    for (const code of ["consent_required", "consent_stale", "stale_review"])
      expect(consentConflict(refusal(code, { package: fresh }), row())).toBe(
        fresh,
      );
  });

  it("reopens nothing without a fresh row of the same package", () => {
    expect(
      consentConflict(
        refusal("consent_stale", { capabilities: none, release: 5 }),
        row(),
      ),
    ).toBeNull();
    expect(
      consentConflict(
        refusal("consent_stale", { package: row() }),
        row({ package_id: 8 }),
      ),
    ).toBeNull();
    expect(consentConflict(new AomiError("agent_listed"), row())).toBeNull();
  });

  it("reopens an unreadable fresh row only to say it can't be accepted", () => {
    const partial = row({
      capabilities: { ...none, secrets: undefined } as never,
    });
    for (const [code, fresh] of [
      ["consent_stale", partial],
      ["consent_stale", row({ readable: false })],
      ["consent_stale", row({ readable: undefined })],
      ["capabilities_unreadable", row()],
    ] as const)
      expect(
        packageReview(
          consentConflict(refusal(code, { package: fresh }), row())!,
        ),
      ).toEqual({ unreadable: unreadableScope });
  });

  it("reviews a fresh row too partial to show as the shown one, unreadable", () => {
    const shown = row();
    const fresh = consentConflict(
      refusal("stale_review", { package: { package_id: 7 } }),
      shown,
    )!;
    expect(fresh).toMatchObject({ id: shown.id, slots: [], readable: false });
    expect(packageReview(fresh)).toEqual({ unreadable: unreadableScope });
  });
});
