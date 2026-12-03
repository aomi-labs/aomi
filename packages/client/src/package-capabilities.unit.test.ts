import { describe, expect, it } from "vitest";
import { AccountGraphApiError } from "./account/graph";
import { AomiError } from "./api-error";
import {
  addedScope,
  capabilityLines,
  consentConflict,
  packageReview,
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
    chains: ["base"],
    prepares: [],
    enabled: true,
    reason: "chosen_on",
    needs_consent: true,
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
      "Asks you to sign OrderComponents for Seaport on Base at 0xabc (version 1.6)",
      "Asks you to sign OrderComponents for Seaport on Ethereum (any version)",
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
      "Asks you to sign an EVM message on Base (any version)",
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
      "Asks you to sign Permit on Base at 0xabc (version 1)",
    ]);
    expect(signs("2")).toEqual([
      "Asks you to sign Permit on Base at 0xabc (version 2)",
    ]);
    expect(signs()).toEqual([
      "Asks you to sign Permit on Base at 0xabc (any version)",
    ]);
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
      row({ unreadable: true }),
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
      expect(consentConflict(refusal(code, { package: fresh }), 7)).toBe(fresh);
  });

  it("reopens nothing without a fresh row of the same package", () => {
    expect(
      consentConflict(
        refusal("consent_stale", { capabilities: none, release: 5 }),
        7,
      ),
    ).toBeNull();
    expect(
      consentConflict(refusal("consent_stale", { package: row() }), 8),
    ).toBeNull();
    expect(consentConflict(new AomiError("agent_listed"), 7)).toBeNull();
  });

  it("reopens an unreadable fresh row only to say it can't be accepted", () => {
    const partial = row({
      capabilities: { ...none, secrets: undefined } as never,
    });
    for (const [code, fresh] of [
      ["consent_stale", partial],
      ["capabilities_unreadable", row()],
    ] as const)
      expect(
        packageReview(consentConflict(refusal(code, { package: fresh }), 7)!),
      ).toEqual({ unreadable: unreadableScope });
  });
});
