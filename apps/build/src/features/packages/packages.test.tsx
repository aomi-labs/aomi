import { NewView } from "./new-view";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AgentDetailView } from "./agent-detail-view";
import {
  agentReleasesFixture,
  agentFixture,
  needsRebuildAgentFixture,
  packageFixture,
  packageReleasesFixture,
  publisherFixture,
} from "./fixtures";
import { InventoryView } from "./inventory-view";
import { OverviewView } from "./overview-view";
import { PackageDetailView } from "./package-detail-view";
import { ReleaseHistory } from "./release-history";
import { ReleasesView } from "./releases-view";
import { callsLabel, fromDate } from "./usage-view";

type Answer = { status?: number; body: unknown };
let routes: Record<string, Answer>;
const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
  const answer = routes[`${init?.method ?? "GET"} ${input}`];
  if (!answer) throw new Error(`unexpected ${init?.method ?? "GET"} ${input}`);
  return Response.json(answer.body, { status: answer.status ?? 200 });
});

beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockClear();
  routes = {
    "GET /api/build/publishers/me": { body: publisherFixture },
    "GET /api/build/packages/trade": { body: packageFixture },
    "GET /api/build/packages/trade/releases": {
      body: { package: "arixoneth/trade", ...packageReleasesFixture },
    },
    "GET /api/build/packages/trade/tokens": { body: { tokens: [] } },
    "GET /api/build/agents/dottie": { body: needsRebuildAgentFixture },
    "GET /api/build/agents/dottie/releases": {
      body: {
        agent: "arixoneth/dottie",
        live: agentReleasesFixture.live,
        releases: agentReleasesFixture.releases,
      },
    },
  };
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderWithQueries(ui: ReactNode) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {ui}
    </QueryClientProvider>,
  );
}

it("lists the publisher's agents and packages apart", async () => {
  const agents = renderWithQueries(<InventoryView only="agents" />);
  expect(await screen.findByText("Hoodit")).toBeInTheDocument();
  // The page is this list, so it can be searched from two rows up.
  expect(
    screen.getByRole("textbox", { name: "Search agents" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Hoodit" })).toHaveAttribute(
    "href",
    "/agents/hoodit",
  );
  expect(screen.getByText("Needs a rebuild")).toBeInTheDocument();
  expect(screen.queryByText("Trade")).not.toBeInTheDocument();
  agents.unmount();

  renderWithQueries(<InventoryView only="packages" />);
  expect(await screen.findByRole("link", { name: /trade/ })).toHaveAttribute(
    "href",
    "/packages/trade",
  );
  // Your own package's page says it once.
  expect(screen.queryByText("Unverified")).toBeNull();
  expect(screen.getByText("No release live")).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Hoodit" }),
  ).not.toBeInTheDocument();
});

it("lists other publishers' packages with the agents that use them", async () => {
  routes["GET /api/build/agents/hoodit"] = { body: agentFixture };
  routes["GET /api/build/agents/dottie"] = {
    body: { ...needsRebuildAgentFixture, live: null },
  };
  routes["GET /api/build/packages/token-notes"] = { body: packageFixture };
  routes["GET /api/public/catalog/packages"] = {
    body: {
      packages: [
        {
          id: "aomi/swap",
          display_name: "Swap",
          description: "Trade one token for another.",
          icon_url: null,
          chains: [],
          tags: ["dex"],
          tool_count: 1,
          skills: [],
          verified: true,
          source: "registry",
        },
      ],
    },
  };
  renderWithQueries(<InventoryView only="packages" />);
  const foreign = await screen.findByRole("list", {
    name: "Packages from other publishers",
  });
  const [swap] = within(foreign).getAllByRole("listitem");
  expect(within(swap).getByText("Swap")).toBeInTheDocument();
  expect(
    within(swap).getByText("by aomi · Trade one token for another."),
  ).toBeInTheDocument();
  expect(within(swap).getByText("Hoodit")).toBeInTheDocument();
  // Your own packages keep their columns and their filter.
  const own = screen.getByRole("list", { name: "Your packages" });
  expect(within(own).getAllByRole("listitem")).toHaveLength(2);
  expect(
    screen
      .getAllByRole("region")
      .every((region) => region.className.includes("max-h-")),
  ).toBe(true);
});

it("names an agent's channel by its bot id when no username is known, with its state at the row end", async () => {
  routes["GET /api/build/agents/hoodit"] = { body: agentFixture };
  routes["GET /api/build/agents/hoodit/releases"] = {
    body: { agent: "arixoneth/hoodit", live: null, releases: [] },
  };
  renderWithQueries(<AgentDetailView name="hoodit" />);
  const channels = await screen.findByRole("list", { name: "Agent channels" });
  const [telegram] = within(channels).getAllByRole("listitem");
  expect(within(telegram).getByText("hoodit_bot")).toBeInTheDocument();
  expect(within(telegram).getByText("Telegram")).toBeInTheDocument();
  expect(screen.queryByText(/talks to Hoodit/)).not.toBeInTheDocument();
  expect(await screen.findByText("Nothing published yet")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Releases" })).toBeInTheDocument();
});

it("lists every release in one scroll area and drops Source when no release shown records one", async () => {
  const none = { status: 200, body: { live: null, releases: [] } };
  routes["GET /api/build/packages/token-notes/releases"] = none;
  routes["GET /api/build/agents/hoodit/releases"] = {
    body: { agent: "arixoneth/hoodit", live: null, releases: [] },
  };
  routes["GET /api/build/packages/trade"] = {
    body: {
      ...packageFixture,
      live: { ...packageFixture.live, source_repo: null, commit: null },
    },
  };
  routes["GET /api/build/agents/hoodit"] = { body: agentFixture };
  routes["GET /api/build/agents/dottie"] = {
    body: { ...needsRebuildAgentFixture, live: null },
  };
  renderWithQueries(<ReleasesView />);
  const list = await screen.findByRole("list", { name: "Releases" });
  expect(within(list).getAllByRole("listitem").length).toBeGreaterThan(0);
  expect(
    screen.getByRole("region", { name: "Releases list" }).className,
  ).toMatch(/max-h-/);
  expect(screen.queryByText("Source")).not.toBeInTheDocument();
  expect(screen.getByText("Version")).toBeInTheDocument();
  expect(screen.getByText(/published before versioning/)).toBeInTheDocument();
  expect(screen.getByText("Recorded")).toBeInTheDocument();
  expect(
    screen.getByRole("button", {
      name: "Search by name, version, number or digest",
    }),
  ).toBeInTheDocument();
});

async function renderAgentWithPackages(more: string[] = []) {
  const live = agentFixture.live!;
  const required = ["arixoneth/trade", "aomi/wallets"];
  const optional = [
    "aomi/zeta",
    "aomi/swap",
    "aomi/alpha",
    "aomi/notes",
    ...more,
  ];
  routes["GET /api/build/agents/hoodit"] = {
    body: {
      ...agentFixture,
      live: {
        ...live,
        manifest: {
          ...live.manifest,
          packages: required,
          defaults: [...optional, required[1]],
        },
      },
      base: { agent: "aomi/main", pinned: 2, live: 2 },
    },
  };
  const entry = (
    id: string,
    display_name: string,
    description: string,
    tags: string[] = [],
    icon_url: string | null = null,
  ) => ({
    id,
    display_name,
    description,
    icon_url,
    chains: [],
    tags,
    tool_count: 1,
    skills: [],
    verified: true,
    source: "registry",
  });
  routes["GET /api/public/catalog/packages"] = {
    body: {
      packages: [
        entry(
          "aomi/wallets",
          "Wallets",
          "See and manage the wallets in this chat.",
          [],
          "/api/packages/aomi%2Fwallets/icon",
        ),
        entry("aomi/alpha", "Alpha Tools", "Research early market signals."),
        entry("aomi/swap", "Swap", "Trade one token for another.", ["dex"]),
        entry("aomi/unrelated", "Unrelated", "Not in this agent."),
      ],
    },
  };
  renderWithQueries(<AgentDetailView name="hoodit" />);
  await screen.findByText("Wallets");
}

const packageRows = () =>
  within(screen.getByRole("list", { name: "Agent packages" })).getAllByRole(
    "listitem",
  );

const packageIds = () =>
  packageRows().map((row) =>
    row.querySelector("[title*='/']")?.getAttribute("title"),
  );

it("lists every agent package in one scroll area, always-on first", async () => {
  await renderAgentWithPackages();
  expect(screen.getByText("Extends")).toHaveTextContent("Extends aomi/main");

  const scroll = screen.getByRole("region", { name: "Agent packages list" });
  expect(scroll).toHaveAttribute("data-list-scroll");
  expect(scroll.className).toMatch(/overflow-y-auto/);
  expect(scroll.className).toMatch(/max-h-/);
  expect(
    within(scroll).getByRole("list", { name: "Agent packages" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Show (all|fewer)/ }),
  ).not.toBeInTheDocument();

  const rows = packageRows();
  expect(rows).toHaveLength(6);
  expect(packageIds()).toEqual([
    "arixoneth/trade",
    "aomi/wallets",
    "aomi/zeta",
    "aomi/swap",
    "aomi/alpha",
    "aomi/notes",
  ]);
  expect(within(rows[0]).getByText("^1")).toBeInTheDocument();
  expect(within(rows[0]).getByText("1.5.0")).toBeInTheDocument();
  expect(within(rows[3]).getByText("No match")).toHaveClass("text-aomi-danger");
  // One quiet word marks the always-on packages; optional rows carry none.
  expect(
    screen.getAllByText("Always on", { selector: "li span" }),
  ).toHaveLength(2);
  expect(within(rows[0]).getByText("Always on")).toBeInTheDocument();
  expect(
    within(rows[2]).queryByText(/always on|optional/i),
  ).not.toBeInTheDocument();
  // Library row: name, "by publisher", verified mark, one-line description.
  expect(within(rows[1]).getByLabelText("Verified")).toBeInTheDocument();
  expect(
    within(rows[1]).getByText(
      "by aomi · See and manage the wallets in this chat.",
    ),
  ).toBeInTheDocument();
  expect(rows[1].querySelector("[data-package-icon]")).toHaveAttribute(
    "data-package-icon",
    "/api/packages/aomi%2Fwallets/icon",
  );
  // The publisher's own package opens its Build page; others are not links.
  expect(within(rows[0]).getByRole("link")).toHaveAttribute(
    "href",
    "/packages/trade",
  );
  expect(within(rows[1]).queryByRole("link")).not.toBeInTheDocument();
  expect(screen.queryByText("Unrelated")).not.toBeInTheDocument();
});

it("draws the mark of its id for a package with no logo and keeps an unknown package's id", async () => {
  await renderAgentWithPackages();
  expect(within(packageRows()[4]).getByText("Alpha Tools")).toBeInTheDocument();
  const alpha = packageRows()[4];
  expect(
    alpha.querySelector("[data-identity=package] svg"),
  ).toBeInTheDocument();
  expect(alpha.querySelector("[data-package-icon]")).toBeNull();
  expect(within(packageRows()[2]).getByText("zeta")).toBeInTheDocument();
  expect(packageIds()[2]).toBe("aomi/zeta");
});

it("searches agent packages by name, id, description and tag, and says when none match", async () => {
  await renderAgentWithPackages(["aomi/one", "aomi/two"]);
  const search = screen.getByRole("textbox", { name: "Search agent packages" });
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent("8 packages");

  fireEvent.change(search, { target: { value: "alpha tools" } });
  expect(packageIds()).toEqual(["aomi/alpha"]);
  expect(status).toHaveTextContent("1 of 8 packages");

  fireEvent.change(search, { target: { value: "arixoneth/" } });
  expect(packageIds()).toEqual(["arixoneth/trade"]);

  fireEvent.change(search, { target: { value: "manage the wallets" } });
  expect(packageIds()).toEqual(["aomi/wallets"]);

  fireEvent.change(search, { target: { value: "dex" } });
  expect(packageIds()).toEqual(["aomi/swap"]);

  fireEvent.change(search, { target: { value: "nothing like it" } });
  expect(
    screen.queryByRole("list", { name: "Agent packages" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText("No packages match “nothing like it”"),
  ).toBeInTheDocument();
  expect(status).toHaveTextContent("0 of 8 packages");

  fireEvent.keyDown(search, { key: "Escape" });
  expect(search).toHaveValue("");
  expect(packageRows()).toHaveLength(8);

  fireEvent.change(search, { target: { value: "swap" } });
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(packageRows()).toHaveLength(8);
});

it("filters agent packages to always-on or optional", async () => {
  await renderAgentWithPackages(["aomi/one", "aomi/two"]);
  const filter = screen.getByRole("radiogroup", { name: "Show packages" });
  expect(within(filter).getByRole("radio", { name: /All 8/ })).toBeChecked();

  fireEvent.click(within(filter).getByRole("radio", { name: /Always on 2/ }));
  expect(packageIds()).toEqual(["arixoneth/trade", "aomi/wallets"]);

  fireEvent.click(within(filter).getByRole("radio", { name: /Optional 6/ }));
  expect(packageIds()).toEqual([
    "aomi/zeta",
    "aomi/swap",
    "aomi/alpha",
    "aomi/notes",
    "aomi/one",
    "aomi/two",
  ]);
  fireEvent.change(
    screen.getByRole("textbox", { name: "Search agent packages" }),
    { target: { value: "wallets" } },
  );
  expect(screen.getByText("No packages match “wallets”")).toBeInTheDocument();
});

it("shows older configs with no defaults without a filter", async () => {
  routes["GET /api/build/agents/hoodit"] = { body: agentFixture };
  renderWithQueries(<AgentDetailView name="hoodit" />);
  expect(
    await screen.findAllByText("Always on", { selector: "li span" }),
  ).toHaveLength(2);
  expect(
    screen.queryByRole("radiogroup", { name: "Show packages" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("textbox", { name: "Search agent packages" }),
  ).toBeNull();
});

it("tells the builder an agent carried over from an earlier deployment needs a rebuild", async () => {
  renderWithQueries(<AgentDetailView name="dottie" />);
  const notice = await screen.findByText(
    /Needs a rebuild: this agent was carried over/,
  );
  expect(notice).toHaveTextContent("Check package releases first");
  expect(notice).toHaveTextContent(
    `AOMI_BUILD_URL=${window.location.origin} aomi build publish --promote --agent dottie`,
  );
  expect(notice).not.toHaveTextContent("<package>");
  expect(
    screen.queryByRole("button", { name: /save/i }),
  ).not.toBeInTheDocument();
  // The release history: number as the title, digest and date under it.
  const releases = await screen.findByRole("list", { name: "Releases" });
  expect(within(releases).getByText("Release #3")).toBeInTheDocument();
  expect(within(releases).getByText("37be02d")).toBeInTheDocument();
});

it("shows a migrated agent config, which has no digest, as #1", async () => {
  // The cut migrated every app in as agent config #1 without a file digest.
  const migrated = {
    number: 1,
    digest: null,
    created_at: "2026-11-11T14:02:00Z",
  };
  routes["GET /api/build/agents/hoodit"] = {
    body: { ...agentFixture, live: { ...agentFixture.live!, ...migrated } },
  };
  routes["GET /api/build/agents/hoodit/releases"] = {
    body: { agent: "arixoneth/hoodit", live: 1, releases: [migrated] },
  };
  const detail = renderWithQueries(<AgentDetailView name="hoodit" />);
  expect(await screen.findByText("#1")).toBeInTheDocument();
  const releases = await screen.findByRole("list", { name: "Releases" });
  expect(within(releases).getByText("Release #1")).toBeInTheDocument();
  expect(within(releases).getByText("–")).toBeInTheDocument();
  detail.unmount();

  routes["GET /api/build/packages/token-notes/releases"] = {
    body: { live: null, releases: [] },
  };
  routes["GET /api/build/agents/dottie"] = {
    body: { ...needsRebuildAgentFixture, live: null },
  };
  renderWithQueries(<ReleasesView />);
  const list = await screen.findByRole("list", { name: "Releases" });
  expect(within(list).getByText("release #1")).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", {
      name: "Search by name, version, number or digest",
    }),
  );
  fireEvent.change(
    screen.getByRole("textbox", {
      name: "Search by name, version, number or digest",
    }),
    {
      target: { value: "37be" },
    },
  );
  expect(screen.getByText("release #3 · 37be02d")).toBeInTheDocument();
  expect(screen.queryByText("release #1")).not.toBeInTheDocument();
});

it("offers a republish when the agent it extends has moved on", async () => {
  routes["GET /api/build/agents/dottie"] = {
    body: {
      ...needsRebuildAgentFixture,
      agent: { ...needsRebuildAgentFixture.agent, status: "active" },
      base: { agent: "aomi/main", pinned: 3, live: 5 },
    },
  };
  renderWithQueries(<AgentDetailView name="dottie" />);
  expect(
    await screen.findByText(
      /release 5 is live now\. Republish to take its packages/,
    ),
  ).toHaveTextContent("Built on aomi/main release 3");
  expect(
    screen.getByText(/aomi build publish --promote --agent dottie/),
  ).toBeInTheDocument();
});

it("lists and unlists a package, then shows an operator removal reason", async () => {
  const path = "/api/build/packages/trade";
  const setState = (listing: string) => {
    routes[`GET ${path}`] = {
      body: {
        ...packageFixture,
        verified: false,
        package: {
          ...packageFixture.package,
          listing,
          listed: listing === "listed",
          delisted:
            listing === "delisted"
              ? { reason: "Withdrawn release", at: "today" }
              : null,
        },
      },
    };
  };
  setState("unlisted");
  routes[`PUT ${path}/listing`] = { body: { listed: true } };
  renderWithQueries(<PackageDetailView name="trade" />);
  const list = await screen.findByRole("switch", {
    name: "Listed in the Library",
  });
  expect(list).not.toBeChecked();
  expect(screen.getByText("Unverified")).toBeVisible();
  setState("listed");
  fireEvent.click(list);
  await waitFor(() => expect(list).toBeChecked());
  expect(fetchMock).toHaveBeenCalledWith(
    `${path}/listing`,
    expect.objectContaining({ method: "PUT", body: '{"listed":true}' }),
  );
  setState("delisted");
  routes[`PUT ${path}/listing`] = {
    status: 409,
    body: { error: "package_delisted", message: "Withdrawn" },
  };
  fireEvent.click(list);
  expect(await screen.findByText("Removed by Aomi")).toBeVisible();
  expect(screen.getByText("Withdrawn release")).toBeVisible();
  expect(list).toBeDisabled();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "package_delisted: Withdrawn",
  );
});

it("previews the tokens of an unverified release to its publisher", async () => {
  routes["GET /api/build/packages/trade"] = {
    body: { ...packageFixture, verified: false },
  };
  routes["GET /api/build/packages/trade/tokens"] = {
    body: {
      tokens: [
        {
          label: "receipt",
          addresses: { base: "0x4e65fe4dba92790696d040ac24aa414708f5c0ab" },
          symbol: "lUSDC",
          name: "Lend USDC",
          icon: null,
          underlying: null,
        },
      ],
    },
  };
  renderWithQueries(<PackageDetailView name="trade" />);
  expect(await screen.findByText("lUSDC")).toBeVisible();
  expect(screen.getByText(/Only you see these names and logos/)).toBeVisible();
});

it("archives an agent only after asking, and offers to restore it", async () => {
  const path = "/api/build/agents/dottie";
  const active = { ...agentFixture };
  routes[`GET ${path}`] = { body: active };
  routes[`PUT ${path}/archive`] = { body: { status: "inactive" } };
  renderWithQueries(<AgentDetailView name="dottie" />);
  fireEvent.click(await screen.findByRole("button", { name: "Archive agent" }));
  expect(fetchMock).not.toHaveBeenCalledWith(
    `${path}/archive`,
    expect.anything(),
  );
  routes[`GET ${path}`] = {
    body: { ...active, agent: { ...active.agent, status: "inactive" } },
  };
  fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
  expect(await screen.findByRole("button", { name: "Restore" })).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith(
    `${path}/archive`,
    expect.objectContaining({ method: "PUT", body: '{"archived":true}' }),
  );
});

it("says in words why a package in use cannot be archived", async () => {
  routes["GET /api/build/packages/trade"] = { body: packageFixture };
  routes["PUT /api/build/packages/trade/archive"] = {
    status: 409,
    body: { code: "package_in_use", message: "It is used by alice/saver" },
  };
  renderWithQueries(<PackageDetailView name="trade" />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Archive package" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
  expect(await screen.findByText("It is used by alice/saver")).toBeVisible();
});

it("tries a live agent on its page and links to its own chat page", async () => {
  routes["GET /api/build/agents/dottie"] = { body: agentFixture };
  renderWithQueries(<AgentDetailView name="dottie" />);
  expect(await screen.findByRole("button", { name: "Try it" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Open chat" })).toHaveAttribute(
    "href",
    `${process.env.NEXT_PUBLIC_CHAT_URL ?? ""}/agent/${agentFixture.agent.id}`,
  );
});

it("offers no chat with a partner's agent, which would not admit its builder", async () => {
  const { live } = agentFixture;
  routes["GET /api/build/agents/dottie"] = {
    body: {
      ...agentFixture,
      live: { ...live, manifest: { ...live!.manifest, audience: "partner" } },
    },
  };
  renderWithQueries(<AgentDetailView name="dottie" />);
  await screen.findByRole("button", { name: "Archive agent" });
  expect(screen.queryByRole("link", { name: "Open chat" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Try it" })).toBeNull();
});

it("archives an agent that never went live", async () => {
  routes["GET /api/build/agents/dottie"] = {
    body: {
      ...agentFixture,
      agent: { ...agentFixture.agent, ready: false },
      live: null,
    },
  };
  renderWithQueries(<AgentDetailView name="dottie" />);
  expect(
    await screen.findByRole("button", { name: "Archive agent" }),
  ).toBeVisible();
});

it("shows an archived package as archived, with nothing to promote or try", async () => {
  routes["GET /api/build/packages/trade"] = {
    body: {
      ...packageFixture,
      package: { ...packageFixture.package, active: false, listed: false },
    },
  };
  renderWithQueries(<PackageDetailView name="trade" />);
  expect(await screen.findByText("Archived")).toBeVisible();
  expect(screen.getByRole("button", { name: "Restore" })).toBeVisible();
  expect(screen.queryByText("Live")).toBeNull();
  expect(screen.queryByRole("button", { name: /^Promote/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Try it" })).toBeNull();
});

it("names no source when the live release was published without one", async () => {
  routes["GET /api/build/packages/trade"] = {
    body: {
      ...packageFixture,
      live: { ...packageFixture.live, source_repo: null, commit: null },
    },
  };
  renderWithQueries(<PackageDetailView name="trade" />);
  expect(
    await screen.findByText("build-core 8.0.0 · SDK 8.0.0"),
  ).toBeInTheDocument();
  expect(screen.getByText("^1.0")).toBeInTheDocument();
  expect(screen.getByText("No source recorded")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Repo" })).not.toBeInTheDocument();
});

it("reads a live package from a host that omits all version fields", async () => {
  routes["GET /api/build/packages/trade"] = {
    body: {
      ...packageFixture,
      live: {
        ...packageFixture.live,
        version: undefined,
        engine: undefined,
        built_with: undefined,
      },
    },
  };
  renderWithQueries(<PackageDetailView name="trade" />);
  expect(
    await screen.findByText("published before versioning"),
  ).toBeInTheDocument();
});

it.each([
  [
    "version_exists",
    "arixoneth/trade 1.5.0 is release 5 already; bump [package] version to publish different content",
  ],
  ["version_invalid", '[package] version is required: write version = "1.0.0"'],
  ["engine_invalid", '[package] engine is required: write engine = "^1.0"'],
  [
    "engine_mismatch",
    "the component imports aomi:package/types@1.0.0, which engine ^1.1 does not allow",
  ],
  ["engine_unsupported", "engine ^2.0: this host serves aomi:package 1.0.0"],
  [
    "provenance_invalid",
    "the bundle has no provenance.json; pack it with aomi-build-core 8 or later",
  ],
])("shows the manager's %s refusal verbatim", async (code, message) => {
  routes["GET /api/build/packages/trade"] = {
    status: code === "version_exists" ? 409 : 422,
    body: { code, message },
  };
  renderWithQueries(<PackageDetailView name="trade" />);
  expect(await screen.findByText(`${code}: ${message}`)).toBeInTheDocument();
});

it("says so when the live release moved before a promote", async () => {
  routes["POST /api/build/packages/trade/promote"] = {
    status: 409,
    body: { code: "live_changed", message: "live moved", live: 6 },
  };
  renderWithQueries(<PackageDetailView name="trade" />);
  fireEvent.click(
    within(
      await screen.findByRole("group", { name: "Package sections" }),
    ).getByRole("button", { name: "Releases" }),
  );
  await screen.findByText("1.6.0");
  expect(screen.getByText("0.0.4")).toBeInTheDocument();
  expect(screen.getByText("published before versioning")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Promote" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The live release moved to #6 since this page loaded. Nothing was promoted",
  );
  const promote = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  )!;
  expect(JSON.parse(String(promote[1]!.body))).toEqual({
    release: 6,
    expected_live: 5,
  });
  expect(screen.getByRole("button", { name: "Roll back" })).toBeInTheDocument();
});

it("replaces a builder secret through the package's secret route, never showing the value", async () => {
  routes["PUT /api/build/packages/trade/secrets/GMGN_API_KEY"] = {
    body: { slot: "GMGN_API_KEY", status: "set" },
  };
  renderWithQueries(<PackageDetailView name="trade" />);
  fireEvent.click(
    within(
      await screen.findByRole("group", { name: "Package sections" }),
    ).getByRole("button", { name: "Guards" }),
  );
  expect(screen.getByText("api.gmgn.ai")).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Verified" })).toBeInTheDocument();
  fireEvent.click(
    within(screen.getByRole("group", { name: "Package sections" })).getByRole(
      "button",
      { name: "Secrets" },
    ),
  );
  expect(screen.getByText("People add it")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add value" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Replace" }));
  fireEvent.change(screen.getByLabelText("New value for GMGN_API_KEY"), {
    target: { value: "new-secret" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(
    await screen.findByRole("button", { name: "Replace" }),
  ).toBeInTheDocument();
  const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT")!;
  expect(put[0]).toBe("/api/build/packages/trade/secrets/GMGN_API_KEY");
  expect(JSON.parse(String(put[1]!.body))).toEqual({ value: "new-secret" });
  expect(screen.queryByDisplayValue("new-secret")).not.toBeInTheDocument();
});

it("draws the package's icon as the Library does and checks an SVG before it is committed", async () => {
  renderWithQueries(<PackageDetailView name="trade" />);
  await screen.findByRole("heading", { name: "trade" });
  const marks = document.querySelectorAll<HTMLElement>("[data-package-icon]");
  expect([...marks].map((mark) => mark.dataset.packageIcon)).toEqual([
    // Its title, the Library card and the icon check.
    "/api/packages/arixoneth%2Ftrade/icon",
    "/api/packages/arixoneth%2Ftrade/icon",
    "/api/packages/arixoneth%2Ftrade/icon",
  ]);
  expect(document.querySelector("img")).toBeNull();

  const input = screen.getByLabelText("SVG icon");
  // jsdom's File has no arrayBuffer().
  const file = (text: string) =>
    Object.assign(new File([text], "logo.svg"), {
      arrayBuffer: async () => new TextEncoder().encode(text).buffer,
    });
  const red =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="red"/></svg>';
  fireEvent.change(input, { target: { files: [file(red)] } });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "logo.svg: the colour fill: red is not allowed; use currentColor or none",
  );

  const createObjectURL = vi.fn(() => "blob:icon");
  vi.stubGlobal(
    "URL",
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }),
  );
  const good =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor"/></svg>';
  fireEvent.change(input, { target: { files: [file(good)] } });
  expect(await screen.findByText(/logo\.svg passes/)).toBeInTheDocument();
  expect(
    [...document.querySelectorAll<HTMLElement>("[data-package-icon]")].map(
      (mark) => mark.dataset.packageIcon,
    ),
  ).toContain("blob:icon");
});

it("shows a package's call counts, unavailable before counting started", () => {
  const today = new Date("2026-12-01T12:00:00Z");
  // The label leaves out the year only while it is the current one.
  vi.setSystemTime(today);
  const calls = packageFixture.calls!;
  expect(callsLabel(calls, today)).toEqual({
    count: "42 · 2 errors",
    note: "Since Nov 23",
  });
  expect(
    callsLabel({ ...calls, coverage_from: "2026-10-01" }, today).note,
  ).toBeNull();
  expect(callsLabel({ ...calls, coverage_from: null }, today).count).toBe(
    "Unavailable",
  );
  expect(callsLabel(null, today).count).toBe("Unavailable");
});

it("shows the real seven-day usage totals including zero billed calls", async () => {
  routes[`GET /api/build/operate/usage?fromDate=${fromDate("7 days")}`] = {
    body: {
      daily: [{ creditsUsed: 15 }, { creditsUsed: 25 }],
      statement: { available: true, revenue: [] },
    },
  };
  renderWithQueries(<OverviewView />);
  const summary = within(
    await screen.findByRole("region", { name: "Summary" }),
  );
  expect(await summary.findByText("40")).toBeInTheDocument();
  expect(summary.getByText("7 days · 0 billed calls")).toBeInTheDocument();
  expect(summary.getByRole("link", { name: "Credits used" })).toHaveAttribute(
    "href",
    "/operate/usage",
  );
});

it("keeps short Overview lists free of a search", async () => {
  renderWithQueries(<OverviewView />);
  expect(await screen.findByRole("link", { name: "Hoodit" })).toHaveAttribute(
    "href",
    "/agents/hoodit",
  );
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("keeps the summary usable with a missing statement and null release digest", async () => {
  const first = packageReleasesFixture.releases[0];
  routes["GET /api/build/packages/trade/releases"] = {
    body: { live: first.number, releases: [{ ...first, digest: null }] },
  };
  renderWithQueries(<OverviewView />);
  expect(await screen.findByText("trade 1.6.0 is live")).toBeInTheDocument();
  const summary = within(screen.getByRole("region", { name: "Summary" }));
  expect(await summary.findAllByText("Unavailable")).toHaveLength(4);
});

it("prepares real CLI commands for this publisher and environment", async () => {
  renderWithQueries(<NewView />);
  fireEvent.click(screen.getByText("New with CLI"));
  expect(
    screen.getByText("npm install -g @aomi-labs/cli@latest"),
  ).toBeVisible();
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: "bad;name" } });
  expect(screen.queryByText(/build init/)).toBeNull();
  fireEvent.change(field, { target: { value: "prices" } });
  expect(
    await screen.findByText(
      "aomi build init prices --publisher arixoneth && cd prices",
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "Add agent" }));
  expect(screen.getByText("aomi build new agent prices")).toBeInTheDocument();
  expect(
    screen.getByText(
      `AOMI_BUILD_URL=${window.location.origin} aomi build publish --agent prices`,
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByText("Migrate"));
  expect(screen.getByText(/aomi build migrate --out/)).toBeInTheDocument();
});

it("explains unavailable package content before promotion", async () => {
  routes["GET /api/build/packages/trade"] = {
    body: { ...packageFixture, live: null, slots: [] },
  };
  renderWithQueries(<PackageDetailView name="trade" />);
  expect(
    await screen.findByText("Shows once a release is live"),
  ).toBeInTheDocument();
  for (const tab of ["Skills", "Tools", "Guards"]) {
    fireEvent.click(screen.getByText(tab));
    expect(
      screen.getByText(`Promote a release to see its ${tab.toLowerCase()}`),
    ).toBeInTheDocument();
  }
  fireEvent.click(screen.getByText("View releases"));
  expect(
    await screen.findByRole("list", { name: "Releases" }),
  ).toBeInTheDocument();
});

it("only suggests publishing missing dependencies owned by this publisher", async () => {
  routes["GET /api/build/agents/dottie"] = {
    body: {
      ...needsRebuildAgentFixture,
      live: {
        ...agentFixture.live!,
        manifest: {
          ...agentFixture.live!.manifest,
          packages: ["arixoneth/trade", "arixoneth/token-notes", "aomi/swap"],
        },
      },
    },
  };
  renderWithQueries(<AgentDetailView name="dottie" />);
  expect(await screen.findByText(/--package token-notes/)).toBeInTheDocument();
  expect(screen.queryByText(/--package (trade|swap)/)).toBeNull();
  expect(screen.queryByText(/live since/)).toBeNull();
});

it("opens on the Savings Vault starter with fork, rename and publish steps", async () => {
  renderWithQueries(<NewView />);
  expect(screen.getByRole("link", { name: /Fork on GitHub/ })).toHaveAttribute(
    "href",
    "https://github.com/aomi-labs/example/fork",
  );
  expect(screen.getByRole("link", { name: "Create with AI" })).toHaveAttribute(
    "href",
    "/create",
  );
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Already forked/ }));
  const url = screen.getByRole("textbox", { name: /HTTPS URL/ });
  fireEvent.change(url, {
    target: { value: "https://github.com/team/repo;echo" },
  });
  expect(screen.queryByText(/^git clone/)).toBeNull();
  fireEvent.change(url, {
    target: { value: "https://github.com/team/renamed.git" },
  });
  expect(
    screen.getByText(
      "git clone https://github.com/team/renamed.git aomi-starter && cd aomi-starter/extend",
    ),
  ).toBeVisible();
  expect(await screen.findByText(/arixoneth\/savings-vault/)).toBeVisible();
  expect(screen.getByText(/pay for guest model usage/)).toBeVisible();
  expect(
    screen.getByText(
      `AOMI_BUILD_URL=${window.location.origin} aomi build publish --package savings-vault`,
    ),
  ).toBeVisible();
  expect(
    screen.getByText(
      `AOMI_BUILD_URL=${window.location.origin} aomi build publish --agent saver`,
    ),
  ).toBeVisible();
});

it("keeps a Package draft across tabs and reloads but rebuilds after edits", async () => {
  const page = renderWithQueries(<NewView />);
  fireEvent.click(screen.getByText("Package"));
  const name = await screen.findByRole("textbox", { name: "Package name" });
  fireEvent.change(name, { target: { value: "ticker" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Description" }), {
    target: { value: "Market notes" },
  });
  fireEvent.change(
    screen.getByRole("textbox", { name: "Skill instructions" }),
    { target: { value: "Summarize quotes." } },
  );
  fireEvent.change(screen.getByLabelText("Version"), {
    target: { value: "0.2.1" },
  });
  fireEvent.click(screen.getByLabelText(/Include a Rust tool/));
  fireEvent.change(screen.getByLabelText("Rust source"), {
    target: { value: "pub struct Quote;" },
  });
  fireEvent.change(screen.getByLabelText("Test fixture (JSON)"), {
    target: { value: '{"args":{}}' },
  });
  fireEvent.click(screen.getByText("Agent"));
  fireEvent.click(screen.getByText("Package"));
  expect(screen.getByRole("textbox", { name: "Package name" })).toHaveValue(
    "ticker",
  );
  fetchMock.mockResolvedValueOnce(
    new Response("bundle", {
      headers: {
        "content-type": "application/x-tar",
        "x-aomi-tests": "0",
        "x-aomi-digest": "deadbeef",
      },
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Build and test" }));
  expect(
    await screen.findByRole("button", { name: "Publish package" }),
  ).toBeEnabled();
  fireEvent.change(name, { target: { value: "ticker2" } });
  expect(screen.queryByRole("button", { name: "Publish package" })).toBeNull();
  page.unmount();
  renderWithQueries(<NewView />);
  const restored = await screen.findByRole("textbox", { name: "Package name" });
  expect(screen.getByLabelText("Version")).toHaveValue("0.2.1");
  expect(restored).toHaveValue("ticker2");
  expect(screen.getByLabelText("Description")).toHaveValue("Market notes");
  expect(screen.getByLabelText("Skill instructions")).toHaveValue(
    "Summarize quotes.",
  );
  expect(screen.getByLabelText("Rust source")).toHaveValue("pub struct Quote;");
  expect(screen.getByLabelText("Test fixture (JSON)")).toHaveValue(
    '{"args":{}}',
  );
  expect(screen.getByText("Build and test")).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Publish package" })).toBeNull();
});

it("keeps the draft storage warning until storage works, through build and publish", async () => {
  const denied = () => {
    throw new Error("denied");
  };
  const write = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(denied);
  const remove = vi
    .spyOn(Storage.prototype, "removeItem")
    .mockImplementation(denied);
  try {
    renderWithQueries(<NewView />);
    fireEvent.click(screen.getByText("Package"));
    fireEvent.change(await screen.findByLabelText("Package name"), {
      target: { value: "ticker" },
    });
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "Market notes" },
    });
    fireEvent.change(screen.getByLabelText("Skill instructions"), {
      target: { value: "Summarize." },
    });
    const build = async () => {
      fetchMock.mockResolvedValueOnce(
        new Response("bundle", {
          headers: {
            "content-type": "application/x-tar",
            "x-aomi-tests": "0",
            "x-aomi-digest": "deadbeef",
          },
        }),
      );
      fireEvent.click(screen.getByText("Build and test"));
      return screen.findByText("Publish package");
    };
    await build();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Draft storage unavailable",
    );
    write.mockRestore();
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "Notes" },
    });
    expect(screen.queryByRole("alert")).toBeNull();
    const publish = await build();
    fetchMock.mockResolvedValueOnce(
      Response.json({ release: { number: 1 } }, { status: 201 }),
    );
    fireEvent.click(publish);
    expect(
      await screen.findByText(/Published arixoneth\/ticker #1/),
    ).toBeVisible();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "remove the saved draft",
    );
  } finally {
    write.mockRestore();
    remove.mockRestore();
  }
});

it.each([
  ["person", undefined],
  ["builder", /^You, through your own provider key/],
] as const)(
  "publishes a new agent whose %s pays, person by default",
  async (cost, choice) => {
    routes["POST /api/build/agents/arixoneth%2Fticker/releases"] = {
      status: 201,
      body: { release: { number: 1 } },
    };
    renderWithQueries(<NewView />);
    fireEvent.click(screen.getByText("Agent"));
    fireEvent.change(
      await screen.findByRole("textbox", { name: "Agent name" }),
      { target: { value: "ticker" } },
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "arixoneth/trade" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Agent voice" }), {
      target: { value: "Quote prices." },
    });
    expect(screen.getByRole("radio", { name: /^Each person/ })).toBeChecked();
    expect(screen.queryByText(/Needs a provider key/)).toBeNull();
    if (choice) {
      fireEvent.click(screen.getByRole("radio", { name: choice }));
      expect(screen.getByText(/Needs a provider key assigned/)).toBeVisible();
    }
    fireEvent.click(screen.getByRole("button", { name: "Publish agent" }));
    expect(
      await screen.findByText(/Published arixoneth\/ticker #1/),
    ).toBeVisible();
    expect(Boolean(screen.queryByText(/First assign a provider key/))).toBe(
      cost === "builder",
    );
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    )!;
    const { root } = JSON.parse(String(post[1]!.body));
    expect(JSON.parse(root).agents[0].model_cost).toBe(cost);
  },
);

it("says that publishing over an existing agent applies the chosen payer", async () => {
  renderWithQueries(<NewView />);
  fireEvent.click(screen.getByText("Agent"));
  const name = await screen.findByRole("textbox", { name: "Agent name" });
  fireEvent.change(name, { target: { value: "hoodit2" } });
  expect(screen.queryByText(/already exists/)).toBeNull();
  fireEvent.change(name, { target: { value: "hoodit" } });
  expect(screen.getByText(/arixoneth\/hoodit already exists/)).toBeVisible();
});

it("asks for a sponsor when promoting an agent and shows the refusal", async () => {
  const { live, releases } = agentReleasesFixture;
  routes["POST /api/build/agents/dottie/promote"] = {
    status: 422,
    body: {
      code: "model_not_sponsored",
      message: "no provider key is assigned to arixoneth/dottie",
    },
  };
  renderWithQueries(<ReleaseHistory kind="agent" name="dottie" />);
  fireEvent.click(
    (
      await screen.findAllByRole("button", { name: /^(Promote|Roll back)$/ })
    )[0],
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "model_not_sponsored: no provider key is assigned",
  );
  const post = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  )!;
  expect(JSON.parse(String(post[1]!.body))).toEqual({
    config: releases.find((r) => r.number !== live)!.number,
    expected_live: live,
    require_sponsor: true,
  });
});
