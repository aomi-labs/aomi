import { NewView } from "./new-view";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
  expect(screen.getByPlaceholderText("Search 2 agents")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Hoodit" })).toHaveAttribute(
    "href",
    "/agents/hoodit",
  );
  expect(screen.getByText("Needs a rebuild")).toBeInTheDocument();
  expect(screen.queryByText("Trade")).not.toBeInTheDocument();
  agents.unmount();

  renderWithQueries(<InventoryView only="packages" />);
  expect(
    await screen.findByRole("link", { name: /trade.*Unverified/i }),
  ).toHaveAttribute("href", "/packages/trade");
  expect(screen.getByText("No release live")).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Hoodit" }),
  ).not.toBeInTheDocument();
});

it("lists other publishers' packages as Library rows, naming the one agent that uses them once", async () => {
  routes["GET /api/build/agents/hoodit"] = { body: agentFixture };
  routes["GET /api/build/agents/dottie"] = {
    body: { ...needsRebuildAgentFixture, live: null },
  };
  routes["GET /api/build/packages/token-notes"] = { body: packageFixture };
  routes["GET /api/public/catalog/packages"] = {
    body: {
      packages: [
        {
          id: "aomi/swap", display_name: "Swap", description: "Trade one token for another.",
          icon_url: null, chains: [], tags: ["dex"], tool_count: 1, skills: [], verified: true, source: "registry",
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
  expect(within(swap).getByText("by aomi")).toBeInTheDocument();
  expect(within(swap).getByText("Trade one token for another.")).toBeInTheDocument();
  // Every row is used by Hoodit alone: the header says so (under the list on
  // a phone), the rows do not.
  const section = foreign.closest("section")!;
  expect(within(section).getAllByText("Used by")).toHaveLength(2);
  expect(within(section).getAllByText("Hoodit")).toHaveLength(2);
  expect(within(foreign).queryByText("Hoodit")).toBeNull();
  // Your own packages keep their columns and their search and filter.
  const own = screen.getByRole("list", { name: "Your packages" });
  expect(within(own).getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByRole("textbox", { name: "Search your packages" })).toBeInTheDocument();
  expect(screen.getAllByRole("region").every((region) => region.className.includes("max-h-"))).toBe(true);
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
  expect(within(telegram).getByText("Telegram bot")).toBeInTheDocument();
  expect(screen.queryByText(/talks to Hoodit/)).not.toBeInTheDocument();
  // The explanation sits behind the header's (?), as in Chat.
  expect(screen.getByRole("button", { name: "About Channels" })).toBeInTheDocument();
  expect(await screen.findByText("Nothing published yet")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Releases" })).toBeInTheDocument();
});

it("lists every release in one scroll area and drops Source when no release shown records one", async () => {
  const none = { status: 200, body: { live: null, releases: [] } };
  routes["GET /api/build/packages/token-notes/releases"] = none;
  routes["GET /api/build/agents/hoodit/releases"] = { body: { agent: "arixoneth/hoodit", live: null, releases: [] } };
  routes["GET /api/build/packages/trade"] = {
    body: { ...packageFixture, live: { ...packageFixture.live, source_repo: null, commit: null } },
  };
  routes["GET /api/build/agents/hoodit"] = { body: agentFixture };
  routes["GET /api/build/agents/dottie"] = { body: { ...needsRebuildAgentFixture, live: null } };
  renderWithQueries(<ReleasesView />);
  const list = await screen.findByRole("list", { name: "Releases" });
  expect(within(list).getAllByRole("listitem").length).toBeGreaterThan(0);
  expect(screen.getByRole("region", { name: "Releases list" }).className).toMatch(/max-h-/);
  expect(screen.queryByText("Source")).not.toBeInTheDocument();
  expect(screen.getByText("Version")).toBeInTheDocument();
  expect(screen.getByText(/published before versioning/)).toBeInTheDocument();
  expect(screen.getByText("Recorded")).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Search by name, version, number or digest" })).toBeInTheDocument();
});

async function renderAgentWithPackages() {
  const live = agentFixture.live!;
  const required = ["arixoneth/trade", "aomi/wallets"];
  const optional = ["aomi/zeta", "aomi/swap", "aomi/alpha", "aomi/notes"];
  routes["GET /api/build/agents/hoodit"] = {
    body: {
      ...agentFixture,
      live: { ...live, manifest: { ...live.manifest, packages: required, defaults: [...optional, required[1]] } },
      base: { agent: "aomi/main", pinned: 2, live: 2 },
    },
  };
  const entry = (id: string, display_name: string, description: string, tags: string[] = [], icon_url: string | null = null) =>
    ({ id, display_name, description, icon_url, chains: [], tags, tool_count: 1, skills: [], verified: true, source: "registry" });
  routes["GET /api/public/catalog/packages"] = {
    body: {
      packages: [
        entry("aomi/wallets", "Wallets", "See and manage the wallets in this chat.", [], "/api/packages/aomi%2Fwallets/icon"),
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
  within(screen.getByRole("list", { name: "Agent packages" })).getAllByRole("listitem");

it("lists every agent package as a Library row in one scroll area, always-on first", async () => {
  await renderAgentWithPackages();
  expect(screen.getByText(/6 packages · 2 always on/)).toBeInTheDocument();
  expect(screen.getByText("Extends")).toHaveTextContent("Extends aomi/main");

  const scroll = screen.getByRole("region", { name: "Agent packages list" });
  expect(scroll).toHaveAttribute("data-list-scroll");
  expect(scroll.className).toMatch(/overflow-y-auto/);
  expect(scroll.className).toMatch(/max-h-/);
  expect(within(scroll).getByRole("list", { name: "Agent packages" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Show (all|fewer)/ })).not.toBeInTheDocument();

  const rows = packageRows();
  expect(rows).toHaveLength(6);
  expect(rows.map((row) => row.firstElementChild?.getAttribute("title"))).toEqual([
    "arixoneth/trade", "aomi/wallets", "aomi/zeta", "aomi/swap", "aomi/alpha", "aomi/notes",
  ]);
  expect(within(rows[0]).getByText("^1 → 1.5.0")).toBeInTheDocument();
  expect(within(rows[3]).getByText("^2 → no match")).toHaveClass("text-aomi-danger");
  // One quiet word marks the always-on packages; optional rows carry none.
  expect(screen.getAllByText("Always on", { selector: "li span" })).toHaveLength(2);
  expect(within(rows[0]).getByText("Always on")).toBeInTheDocument();
  expect(within(rows[2]).queryByText(/always on|optional/i)).not.toBeInTheDocument();
  // Library row: name, "by publisher", verified mark, one-line description.
  expect(within(rows[1]).getByText("by aomi")).toBeInTheDocument();
  expect(within(rows[1]).getByLabelText("Verified")).toBeInTheDocument();
  expect(within(rows[1]).getByText("See and manage the wallets in this chat.")).toBeInTheDocument();
  expect(rows[1].querySelector("[data-package-icon]")).toHaveAttribute("data-package-icon", "/api/packages/aomi%2Fwallets/icon");
  // The publisher's own package opens its Build page; others are not links.
  expect(within(rows[0]).getByRole("link")).toHaveAttribute("href", "/packages/trade");
  expect(within(rows[1]).queryByRole("link")).not.toBeInTheDocument();
  expect(screen.queryByText("Unrelated")).not.toBeInTheDocument();
});

it("draws the mark of its id for a package with no logo and keeps an unknown package's id", async () => {
  await renderAgentWithPackages();
  expect(within(packageRows()[4]).getByText("Alpha Tools")).toBeInTheDocument();
  const alpha = packageRows()[4];
  expect(alpha.querySelector("[data-identity=package] svg")).toBeInTheDocument();
  expect(alpha.querySelector("[data-package-icon]")).toBeNull();
  expect(within(packageRows()[2]).getByText("zeta")).toBeInTheDocument();
  expect(within(packageRows()[2]).getByText("aomi/zeta")).toBeInTheDocument();
});

it("searches agent packages by name, id, description and tag, and says when none match", async () => {
  await renderAgentWithPackages();
  const search = screen.getByRole("textbox", { name: "Search agent packages" });
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent("6 packages");
  const names = () => packageRows().map((row) => row.firstElementChild?.getAttribute("title"));

  fireEvent.change(search, { target: { value: "alpha tools" } });
  expect(names()).toEqual(["aomi/alpha"]);
  expect(status).toHaveTextContent("1 of 6 packages");

  fireEvent.change(search, { target: { value: "arixoneth/" } });
  expect(names()).toEqual(["arixoneth/trade"]);

  fireEvent.change(search, { target: { value: "manage the wallets" } });
  expect(names()).toEqual(["aomi/wallets"]);

  fireEvent.change(search, { target: { value: "dex" } });
  expect(names()).toEqual(["aomi/swap"]);

  fireEvent.change(search, { target: { value: "nothing like it" } });
  expect(screen.queryByRole("list", { name: "Agent packages" })).not.toBeInTheDocument();
  expect(screen.getByText("No packages match “nothing like it”")).toBeInTheDocument();
  expect(status).toHaveTextContent("0 of 6 packages");

  fireEvent.keyDown(search, { key: "Escape" });
  expect(search).toHaveValue("");
  expect(packageRows()).toHaveLength(6);

  fireEvent.change(search, { target: { value: "swap" } });
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(packageRows()).toHaveLength(6);
});

it("filters agent packages to always-on or optional", async () => {
  await renderAgentWithPackages();
  const filter = screen.getByRole("radiogroup", { name: "Show packages" });
  expect(within(filter).getByRole("radio", { name: /All 6/ })).toBeChecked();
  const names = () => packageRows().map((row) => row.firstElementChild?.getAttribute("title"));

  fireEvent.click(within(filter).getByRole("radio", { name: /Always on 2/ }));
  expect(names()).toEqual(["arixoneth/trade", "aomi/wallets"]);

  fireEvent.click(within(filter).getByRole("radio", { name: /Optional 4/ }));
  expect(names()).toEqual(["aomi/zeta", "aomi/swap", "aomi/alpha", "aomi/notes"]);
  fireEvent.change(screen.getByRole("textbox", { name: "Search agent packages" }), { target: { value: "wallets" } });
  expect(screen.getByText("No packages match “wallets”")).toBeInTheDocument();
});

it("shows older configs with no defaults without a filter", async () => {
  routes["GET /api/build/agents/hoodit"] = { body: agentFixture };
  renderWithQueries(<AgentDetailView name="hoodit" />);
  expect(await screen.findByText(/2 packages · 2 always on/)).toBeInTheDocument();
  expect(screen.queryByRole("radiogroup", { name: "Show packages" })).not.toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Search agent packages" })).toBeInTheDocument();
});

it("tells the builder an agent carried over from an earlier deployment needs a rebuild", async () => {
  renderWithQueries(<AgentDetailView name="dottie" />);
  const notice = await screen.findByText(
    /Needs a rebuild: this agent was carried over/,
  );
  expect(notice).toHaveTextContent("Check package releases first");
  expect(notice).toHaveTextContent(`AOMI_BUILD_URL=${window.location.origin} aomi build publish --promote --agent dottie`);
  expect(notice).not.toHaveTextContent("<package>");
  expect(
    screen.queryByRole("button", { name: /save/i }),
  ).not.toBeInTheDocument();
  // The release history: number as the title, digest and date under it.
  const releases = await screen.findByRole("list", { name: "Releases" });
  expect(within(releases).getByText("Release #3")).toBeInTheDocument();
  expect(within(releases).getByText("37be02")).toBeInTheDocument();
});

it("shows a migrated agent config, which has no digest, as #1", async () => {
  // The cut migrated every app in as agent config #1 without a file digest.
  const migrated = { number: 1, digest: null, created_at: "2026-11-11T14:02:00Z" };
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
  expect(within(releases).getByText("—")).toBeInTheDocument();
  detail.unmount();

  routes["GET /api/build/packages/token-notes/releases"] = { body: { live: null, releases: [] } };
  routes["GET /api/build/agents/dottie"] = { body: { ...needsRebuildAgentFixture, live: null } };
  renderWithQueries(<ReleasesView />);
  const list = await screen.findByRole("list", { name: "Releases" });
  expect(within(list).getByText("release #1")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "Search by name, version, number or digest" }), {
    target: { value: "37be" },
  });
  expect(screen.getByText("release #3 · 37be02")).toBeInTheDocument();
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
  const list = await screen.findByRole("button", { name: "List publicly" });
  expect(screen.getByText("Unverified")).toBeVisible();
  setState("listed");
  fireEvent.click(list);
  const unlist = await screen.findByRole("button", { name: "Unlist" });
  expect(fetchMock).toHaveBeenCalledWith(
    `${path}/listing`,
    expect.objectContaining({ method: "PUT", body: '{"listed":true}' }),
  );
  setState("delisted");
  routes[`PUT ${path}/listing`] = {
    status: 409,
    body: { error: "package_delisted", message: "Withdrawn" },
  };
  fireEvent.click(unlist);
  expect(await screen.findByText("Removed by Aomi")).toBeVisible();
  expect(screen.getByText("Withdrawn release")).toBeVisible();
  expect(screen.getByRole("button", { name: "List publicly" })).toBeDisabled();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "package_delisted: Withdrawn",
  );
});

it("names no source when the live release was published without one", async () => {
  routes["GET /api/build/packages/trade"] = {
    body: {
      ...packageFixture,
      live: { ...packageFixture.live, source_repo: null, commit: null },
    },
  };
  renderWithQueries(<PackageDetailView name="trade" />);
  expect(await screen.findByText("1.5.0 · built with build-core 8.0.0 · SDK 8.0.0 · needs engine ^1.0")).toBeInTheDocument();
  expect(screen.getByText("^1.0")).toBeInTheDocument();
  expect(await screen.findByText(/no source recorded/)).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Edit in GitHub" }),
  ).not.toBeInTheDocument();
});

it("reads a live package from a host that omits all version fields", async () => {
  routes["GET /api/build/packages/trade"] = {
    body: { ...packageFixture, live: { ...packageFixture.live, version: undefined, engine: undefined, built_with: undefined } },
  };
  renderWithQueries(<PackageDetailView name="trade" />);
  expect(await screen.findByText("0.0.5 · published before versioning")).toBeInTheDocument();
});

it.each([
  ["version_exists", "arixoneth/trade 1.5.0 is release 5 already; bump [package] version to publish different content"],
  ["version_invalid", '[package] version is required: write version = "1.0.0"'],
  ["engine_invalid", '[package] engine is required: write engine = "^1.0"'],
  ["engine_mismatch", "the component imports aomi:package/types@1.0.0, which engine ^1.1 does not allow"],
  ["engine_unsupported", "engine ^2.0: this host serves aomi:package 1.0.0"],
  ["provenance_invalid", "the bundle has no provenance.json; pack it with aomi-build-core 8 or later"],
])("shows the manager's %s refusal verbatim", async (code, message) => {
  routes["GET /api/build/packages/trade"] = { status: code === "version_exists" ? 409 : 422, body: { code, message } };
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
      await screen.findByRole("navigation", { name: "Package sections" }),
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
      await screen.findByRole("navigation", { name: "Package sections" }),
    ).getByRole("button", { name: "Guards" }),
  );
  expect(screen.getByText("api.gmgn.ai")).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Verified" })).toBeInTheDocument();
  fireEvent.click(
    within(
      screen.getByRole("navigation", { name: "Package sections" }),
    ).getByRole("button", { name: "Secrets" }),
  );
  expect(screen.getByText("Users add their own")).toBeInTheDocument();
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
  const red = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="red"/></svg>';
  fireEvent.change(input, { target: { files: [file(red)] } });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "logo.svg: the colour fill: red is not allowed; use currentColor or none",
  );

  const createObjectURL = vi.fn(() => "blob:icon");
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
  const good = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor"/></svg>';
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
  const calls = packageFixture.calls!;
  expect(callsLabel(calls, today)).toEqual({ count: "42 · 2 errors", note: "Since 2026-11-23" });
  expect(callsLabel({ ...calls, coverage_from: "2026-10-01" }, today).note).toBeNull();
  expect(callsLabel({ ...calls, coverage_from: null }, today).count).toBe("Unavailable");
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
  const summary = within(await screen.findByRole("region", { name: "Summary" }));
  expect(await summary.findByRole("link", { name: "Credits used 40 Last 7 days" })).toHaveAttribute("href", "/operate/usage");
  expect(summary.getByRole("link", { name: "Tool calls 0 Last 7 days" })).toHaveAttribute("href", "/operate/usage");
});

it("keeps short Overview lists independently searchable", async () => {
  renderWithQueries(<OverviewView />);
  const packages = await screen.findByPlaceholderText("Search 2 packages");
  const agents = screen.getByPlaceholderText("Search 2 agents");
  fireEvent.change(agents, { target: { value: "no-such-agent" } });
  expect(screen.queryByRole("link", { name: "Hoodit" })).toBeNull();
  expect(packages).toHaveValue("");
  fireEvent.change(agents, { target: { value: "hoodit" } });
  expect(screen.getByRole("link", { name: "Hoodit" })).toHaveAttribute("href", "/agents/hoodit");
});

it("keeps the summary usable with a missing statement and null release digest", async () => {
  const first = packageReleasesFixture.releases[0];
  routes["GET /api/build/packages/trade/releases"] = {
    body: { live: first.number, releases: [{ ...first, digest: null }] },
  };
  renderWithQueries(<OverviewView />);
  expect(await screen.findByText(`trade #${first.number}`)).toBeInTheDocument();
  const summary = within(screen.getByRole("region", { name: "Summary" }));
  expect(summary.getByRole("link", { name: /Packages 2 1 live/ })).toHaveAttribute("href", "/packages");
  expect(summary.getByRole("link", { name: /Agents 2 1 live/ })).toHaveAttribute("href", "/agents");
  expect(await summary.findByRole("link", { name: /Tool calls.*Unavailable/ })).toHaveAttribute("href", "/operate/usage");
});

it("prepares real CLI commands for this publisher and environment", async () => {
  renderWithQueries(<NewView />);
  fireEvent.click(screen.getByText("New with CLI"));
  expect(screen.getByText("npm install -g @aomi-labs/cli@latest")).toBeVisible();
  const field = screen.getByRole("textbox");
  fireEvent.change(field, {target: {value: "bad;name"}});
  expect(screen.queryByText(/build init/)).toBeNull();
  fireEvent.change(field, {target: {value: "prices"}});
  expect(await screen.findByText("aomi build init prices --publisher arixoneth && cd prices")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio",{name:"Add agent"}));
  expect(screen.getByText("aomi build new agent prices")).toBeInTheDocument();
  expect(screen.getByText(`AOMI_BUILD_URL=${window.location.origin} aomi build publish --agent prices`)).toBeInTheDocument();
  fireEvent.click(screen.getByText("Migrate"));
  expect(screen.getByText(/aomi build migrate --out/)).toBeInTheDocument();
});

it("explains unavailable package content before promotion", async () => {
  routes["GET /api/build/packages/trade"] = {body: {...packageFixture, live: null, slots: []}};
  renderWithQueries(<PackageDetailView name="trade"/>);
  expect(await screen.findByText(/Listing enabled/)).toBeInTheDocument();
  for (const tab of ["Skills", "Tools", "Guards"]) {
    fireEvent.click(screen.getByText(tab));
    expect(screen.getByText(`Promote a release to inspect its ${tab.toLowerCase()}.`)).toBeInTheDocument();
  }
  fireEvent.click(screen.getByText("View releases"));
  expect(await screen.findByRole("list", {name: "Releases"})).toBeInTheDocument();
});

it("only suggests publishing missing dependencies owned by this publisher", async () => {
  routes["GET /api/build/agents/dottie"] = { body: {
    ...needsRebuildAgentFixture,
    live: {...agentFixture.live!, manifest: {...agentFixture.live!.manifest,
      packages: ["arixoneth/trade", "arixoneth/token-notes", "aomi/swap"]}},
  }};
  renderWithQueries(<AgentDetailView name="dottie" />);
  expect(await screen.findByText(/--package token-notes/)).toBeInTheDocument();
  expect(screen.queryByText(/--package (trade|swap)/)).toBeNull();
  expect(screen.queryByText(/live since/)).toBeNull();
});

it("opens on the Savings Vault starter with fork, rename and publish steps", async () => {
  renderWithQueries(<NewView />);
  expect(screen.getByRole("link",{name:/Fork on GitHub/})).toHaveAttribute("href","https://github.com/aomi-labs/example/fork");
  expect(screen.getByRole("link",{name:"Create with AI"})).toHaveAttribute("href","/create");
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/Already forked/}));
  const url = screen.getByRole("textbox",{name:/HTTPS URL/});
  fireEvent.change(url,{target:{value:"https://github.com/team/repo;echo"}});
  expect(screen.queryByText(/^git clone/)).toBeNull();
  fireEvent.change(url,{target:{value:"https://github.com/team/renamed.git"}});
  expect(screen.getByText("git clone https://github.com/team/renamed.git aomi-starter && cd aomi-starter/extend")).toBeVisible();
  expect(await screen.findByText(/arixoneth\/savings-vault/)).toBeVisible();
  expect(screen.getByText(/pay for guest model usage/)).toBeVisible();
  expect(screen.getByText(`AOMI_BUILD_URL=${window.location.origin} aomi build publish --package savings-vault`)).toBeVisible();
  expect(screen.getByText(`AOMI_BUILD_URL=${window.location.origin} aomi build publish --agent saver`)).toBeVisible();
});

it("restores package source after a build, requires a new check and clears the draft", async () => {
  const page = renderWithQueries(<NewView />);
  fireEvent.click(screen.getByText("Package"));
  fireEvent.click(await screen.findByLabelText(/Include a Rust tool/));
  const fields = {
    "Package name": "ticker",
    Version: "0.2.1",
    Description: "Market notes",
    "Skill instructions": "Summarize quotes.",
    "Rust source": "pub struct Quote;",
    "Test fixture (JSON)": '{ "args": {} }',
  };
  for (const [label, value] of Object.entries(fields))
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fetchMock.mockResolvedValueOnce(
    new Response("bundle", {
      headers: {
        "content-type": "application/x-tar",
        "x-aomi-tests": "1",
        "x-aomi-digest": "deadbeef",
      },
    }),
  );
  fireEvent.click(screen.getByText("Build and test"));
  expect(await screen.findByText("Publish package")).toBeEnabled();
  page.unmount();

  const restored = renderWithQueries(<NewView />);
  expect(
    await screen.findByRole("checkbox", { name: /Include a Rust tool/ }),
  ).toBeChecked();
  for (const [label, value] of Object.entries(fields))
    expect(screen.getByLabelText(label)).toHaveValue(value);
  expect(screen.queryByText("Publish package")).toBeNull();
  expect(screen.getByText("Build and test")).toBeEnabled();
  vi.spyOn(window, "confirm").mockReturnValueOnce(true);
  fireEvent.click(screen.getByText("Clear draft"));
  restored.unmount();
  renderWithQueries(<NewView />);
  expect(await screen.findByLabelText("Package name")).toHaveValue("");
  expect(screen.getByLabelText(/Include a Rust tool/)).not.toBeChecked();
});

it("keeps local package source separate for each publisher", async () => {
  const page = renderWithQueries(<NewView />);
  fireEvent.click(screen.getByText("Package"));
  fireEvent.change(await screen.findByLabelText("Package name"), {
    target: { value: "first-draft" },
  });
  page.unmount();
  routes["GET /api/build/publishers/me"] = {
    body: { ...publisherFixture, publisher: "another-publisher" },
  };
  renderWithQueries(<NewView />);
  expect(await screen.findByLabelText("Package name")).toHaveValue("");
});

it("warns when the browser cannot save the draft and keeps editing enabled", async () => {
  renderWithQueries(<NewView />);
  fireEvent.click(screen.getByText("Package"));
  const name = await screen.findByLabelText("Package name");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Storage unavailable");
  });
  fireEvent.change(name, { target: { value: "unsaved" } });
  expect(screen.getByText(/Could not save this draft/)).toBeVisible();
  expect(name).toHaveValue("unsaved");
  expect(name).toBeEnabled();
});

it("preserves drafts between tabs and invalidates the bundle after edits", async () => {
  renderWithQueries(<NewView />);
  fireEvent.click(screen.getByText("Package"));
  const name = await screen.findByRole("textbox",{name:"Package name"});
  fireEvent.change(name,{target:{value:"ticker"}});
  fireEvent.change(screen.getByRole("textbox",{name:"Description"}),{target:{value:"Market notes"}});
  fireEvent.change(screen.getByRole("textbox",{name:"Skill instructions"}),{target:{value:"Summarize quotes."}});
  fireEvent.click(screen.getByText("Agent"));
  fireEvent.click(screen.getByText("Package"));
  expect(screen.getByRole("textbox",{name:"Package name"})).toHaveValue("ticker");
  fetchMock.mockResolvedValueOnce(new Response("bundle",{headers:{"content-type":"application/x-tar","x-aomi-tests":"0","x-aomi-digest":"deadbeef"}}));
  fireEvent.click(screen.getByRole("button",{name:"Build and test"}));
  expect(await screen.findByRole("button",{name:"Publish package"})).toBeEnabled();
  fireEvent.change(name,{target:{value:"ticker2"}});
  expect(screen.queryByRole("button",{name:"Publish package"})).toBeNull();
});

it.each([
  ["person", undefined],
  ["builder", /^You, through your own provider key/],
] as const)("publishes a new agent whose %s pays, person by default", async (cost, choice) => {
  routes["POST /api/build/agents/arixoneth%2Fticker/releases"] = { status: 201, body: { release: { number: 1 } } };
  renderWithQueries(<NewView />);
  fireEvent.click(screen.getByText("Agent"));
  fireEvent.change(await screen.findByRole("textbox",{name:"Agent name"}),{target:{value:"ticker"}});
  fireEvent.click(screen.getByRole("checkbox",{name:"arixoneth/trade"}));
  fireEvent.change(screen.getByRole("textbox",{name:"Agent voice"}),{target:{value:"Quote prices."}});
  expect(screen.getByRole("radio",{name:/^Each person/})).toBeChecked();
  expect(screen.queryByText(/Needs a provider key/)).toBeNull();
  if (choice) {
    fireEvent.click(screen.getByRole("radio",{name:choice}));
    expect(screen.getByText(/Needs a provider key assigned/)).toBeVisible();
  }
  fireEvent.click(screen.getByRole("button",{name:"Publish agent"}));
  expect(await screen.findByText(/Published arixoneth\/ticker #1/)).toBeVisible();
  expect(Boolean(screen.queryByText(/First assign a provider key/))).toBe(cost === "builder");
  const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
  const { root } = JSON.parse(String(post[1]!.body));
  expect(JSON.parse(root).agents[0].model_cost).toBe(cost);
});

it("says that publishing over an existing agent applies the chosen payer", async () => {
  renderWithQueries(<NewView />);
  fireEvent.click(screen.getByText("Agent"));
  const name = await screen.findByRole("textbox",{name:"Agent name"});
  fireEvent.change(name,{target:{value:"hoodit2"}});
  expect(screen.queryByText(/already exists/)).toBeNull();
  fireEvent.change(name,{target:{value:"hoodit"}});
  expect(screen.getByText(/arixoneth\/hoodit already exists/)).toBeVisible();
});

it("asks for a sponsor when promoting an agent and shows the refusal", async () => {
  const { live, releases } = agentReleasesFixture;
  routes["POST /api/build/agents/dottie/promote"] = {
    status: 422,
    body: { code: "model_not_sponsored", message: "no provider key is assigned to arixoneth/dottie" },
  };
  renderWithQueries(<ReleaseHistory kind="agent" name="dottie" />);
  fireEvent.click((await screen.findAllByRole("button",{name:/^(Promote|Roll back)$/}))[0]);
  expect(await screen.findByRole("alert")).toHaveTextContent("model_not_sponsored: no provider key is assigned");
  const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
  expect(JSON.parse(String(post[1]!.body))).toEqual({
    config: releases.find((r) => r.number !== live)!.number,
    expected_live: live,
    require_sponsor: true,
  });
});
