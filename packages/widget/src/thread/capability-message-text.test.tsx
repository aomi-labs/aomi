import { render, waitFor } from "@testing-library/react";
import { PuzzlePieceIcon } from "@/icons/ui-icons";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

const searchTokens = vi.hoisted(() =>
  vi.fn(async (_params: { q: string }) => ({ results: [] as unknown[] })),
);
vi.mock("@/account/transport", () => ({
  useAomi: () => ({ raw: { searchTokens } }),
}));
const hints = vi.hoisted(() => ({ value: [] as unknown[] }));
vi.mock("@assistant-ui/react", () => ({
  useMessage: (select: (state: unknown) => unknown) =>
    select({ metadata: { custom: { aomiCapabilityHints: hints.value } } }),
}));
vi.mock("@aomi-labs/react", async (original) => ({
  ...(await original<typeof import("@aomi-labs/react")>()),
  useControl: () => ({ state: { agentCards: [] } }),
}));
vi.mock("@/composer/capability-composer/catalog", async (original) => ({
  ...(await original<
    typeof import("@/composer/capability-composer/catalog")
  >()),
  usePackagePickerItems: () => [],
}));
vi.mock("@/wallet/network-preferences", () => ({
  useOptionalAomiWalletNetworkPreferences: () => null,
}));
vi.mock("@/wallet/context", () => ({
  useAomiWalletKit: () => ({ wallets: [] }),
}));

import {
  CapabilityMessageText,
  splitCapabilityText,
} from "./capability-message-text";

describe("splitCapabilityText", () => {
  it("replaces the exact routed capability token without changing surrounding copy", () => {
    const capability = {
      kind: "agent" as const,
      id: "agent:aomi/default",
      label: "Basic",
      token: "▦ Basic",
      Icon: PuzzlePieceIcon,
    };

    expect(
      splitCapabilityText("Ask ▦ Basic to check Base", [capability]),
    ).toEqual([
      { type: "text", text: "Ask " },
      { type: "capability", capability },
      { type: "text", text: " to check Base" },
    ]);
  });

  it("keeps the selected package when another publisher uses the same label", () => {
    const saved = {
      kind: "package" as const,
      id: "aomi/aave",
      label: "Aave",
      token: "▣ Aave",
      Icon: PuzzlePieceIcon,
    };
    const catalog = { ...saved, id: "other/aave" };
    expect(splitCapabilityText("▣ Aave", [saved, catalog], [saved])).toEqual([
      { type: "capability", capability: saved },
    ]);
  });

  it("leaves ordinary message text untouched", () => {
    expect(splitCapabilityText("Ask Basic to check Base", [])).toEqual([
      { type: "text", text: "Ask Basic to check Base" },
    ]);
  });
});

it("shows selected agents alongside inline packages without duplicating existing agent mentions", () => {
  const agent = {
    kind: "agent" as const,
    id: "agent:2937773",
    label: "Cambrian",
    token: "▦ Cambrian",
    Icon: PuzzlePieceIcon,
  };
  const pkg = {
    kind: "package" as const,
    id: "aomi/across",
    label: "Across",
    token: "▣ Across",
    Icon: PuzzlePieceIcon,
  };
  const segments = splitCapabilityText(
    "▣ Across now what can you do?",
    [agent, pkg],
    [agent, pkg],
  );
  expect(
    segments
      .filter((s) => s.type === "capability")
      .map((s) => s.type === "capability" && s.capability.label),
  ).toEqual(["Cambrian", "Across"]);
  expect(
    splitCapabilityText("▦ Cambrian hello", [agent], [agent]).filter(
      (s) => s.type === "capability",
    ),
  ).toHaveLength(1);
  expect(splitCapabilityText("hello", [agent], [])).toEqual([
    { type: "text", text: "hello" },
  ]);
});

it("old_skill_mention_renders_as_package", () => {
  // A message saved before skills folded into packages: "✦ Aave" in the text,
  // and the history hint line read back as a package id.
  hints.value = [{ kind: "package", id: "aave" }];
  const props = {
    type: "text",
    text: "✦ Aave supply 5 USDC",
    status: { type: "complete" },
  } as unknown as ComponentProps<typeof CapabilityMessageText>;
  const { container } = render(<CapabilityMessageText {...props} />);
  const chip = container.querySelector(".text-aomi-accent-strong");
  expect(chip?.textContent).toBe("Aave");
  expect(chip?.querySelector("svg")).not.toBeNull();
  expect(container.textContent).toBe("Aave supply 5 USDC");
});

it("token_hint_round_trip_renders_a_token_chip", async () => {
  // A send's "$" pick: the hint block goes out with the text, and the bubble
  // reads it back from history as a `$SYMBOL` chip; its chain shows only
  // when the message tagged one (the search was scoped to it).
  const {
    appendCapabilityHints,
    capabilityHintPayload,
    extractCapabilityHints,
  } = await import("@aomi-labs/client");
  const id = "eip155:8453/0x9ded000000000000000000000000000000000001";
  const solana =
    "solana:mainnet-beta/So11111111111111111111111111111111111111112";
  const props = {
    type: "text",
    text: "buy $SHIB",
    status: { type: "complete" },
  } as unknown as ComponentProps<typeof CapabilityMessageText>;

  hints.value = extractCapabilityHints(
    appendCapabilityHints(
      "buy $SHIB",
      capabilityHintPayload([
        { kind: "token", id, label: "SHIB", deployments: [id, solana] },
      ]),
    ),
  );
  const asset = render(<CapabilityMessageText {...props} />);
  const chip = asset.container.querySelector(".text-aomi-accent-strong");
  expect(chip?.textContent).toBe("SHIB");
  expect(chip?.querySelector('[data-token-mark="generic"]')).not.toBeNull();
  expect(chip?.querySelectorAll("svg")).toHaveLength(0);
  expect(asset.container.textContent).toBe("buy SHIB");
  asset.unmount();

  const scopedId = "eip155:8453/0x9ded000000000000000000000000000000000002";
  hints.value = extractCapabilityHints(
    appendCapabilityHints(
      "buy $SHIB",
      capabilityHintPayload([
        { kind: "chain", id: "eip155:8453" },
        { kind: "token", id: scopedId, label: "SHIB" },
      ]),
    ),
  );
  const scoped = render(<CapabilityMessageText {...props} />);
  const scopedChip = [
    ...scoped.container.querySelectorAll(".text-aomi-accent-strong"),
  ].find((node) => node.textContent === "SHIB");
  expect(scopedChip?.querySelectorAll("svg")).toHaveLength(1);
});

it("restores saved token marks by deployment and shares the lookup across tags", async () => {
  const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const chain = "solana:mainnet-beta";
  searchTokens.mockClear().mockImplementation(async ({ q }) => ({
    results: [
      {
        // Non-native lookups use the mint. Even if search returns USDC for
        // a different case, the mark must match the exact saved deployment.
        symbol: q === "SOL" ? "SOL" : "USDC",
        icon: q === "SOL" ? "token:sol-registry" : "token:usdc-registry",
        deployments: [{ chain, address: q === "SOL" ? "native" : mint }],
      },
    ],
  }));
  hints.value = [
    { kind: "token", label: "USDC", id: chain + "/" + mint },
    { kind: "token", label: "SOL", id: "solana:mainnet/native" },
    { kind: "token", label: "USDC", id: chain + "/" + mint },
    { kind: "token", label: "USDC", id: chain + "/" + mint.toLowerCase() },
  ];
  const props = {
    type: "text",
    text: "swap $USDC to $SOL, check $USDC and $USDC",
    status: { type: "complete" },
  } as unknown as ComponentProps<typeof CapabilityMessageText>;
  const { container } = render(<CapabilityMessageText {...props} />);
  await waitFor(() =>
    expect(
      Array.from(container.querySelectorAll("[data-token-mark]"), (node) =>
        node.getAttribute("data-token-mark"),
      ),
    ).toEqual([
      "/api/tokens/usdc-registry/icon",
      "/api/tokens/sol-registry/icon",
      "/api/tokens/usdc-registry/icon",
      "generic",
    ]),
  );
  expect(searchTokens.mock.calls.map(([params]) => params.q).sort()).toEqual(
    [mint, "SOL", mint.toLowerCase()].sort(),
  );
});

it("restores a position logo by its saved package, never by its label", async () => {
  const {
    appendCapabilityHints,
    capabilityHintPayload,
    extractCapabilityHints,
  } = await import("@aomi-labs/client");
  const label = "Aave V3 Pool";
  const id = "eip155:8453/pool/0x1111111111111111111111111111111111111111";
  hints.value = extractCapabilityHints(
    appendCapabilityHints(
      "◆ Aave V3 Pool withdraw",
      capabilityHintPayload([
        { kind: "position", id, label, package: "aomi/aave" },
      ]),
    ),
  );
  const props = {
    type: "text",
    text: "◆ Aave V3 Pool withdraw",
    status: { type: "complete" },
  } as unknown as ComponentProps<typeof CapabilityMessageText>;
  const page = render(<CapabilityMessageText {...props} />);
  const tag = () => page.container.querySelector("[data-message-tag]");
  expect(tag()?.textContent).toBe(label);
  expect(tag()?.querySelector("[data-package-icon]")).toHaveAttribute(
    "data-package-icon",
    "/api/packages/aomi%2Faave/icon",
  );

  hints.value = [{ kind: "position", id, label }];
  page.rerender(<CapabilityMessageText {...props} />);
  expect(tag()?.querySelector("[data-package-icon]")).toBeNull();
  expect(tag()?.querySelector("svg")).not.toBeNull();
});
