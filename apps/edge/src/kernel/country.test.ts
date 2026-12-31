// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { EdgeEnv } from "../env";
import { handleRequest } from "../handler";
import type { FetchLike } from "./proxy";
import { cloudflareCountry, COUNTRY_PATH, countryResponse } from "./country";

const PORTAL = "https://aomi.chat";
const LANDING = "https://aomi.dev";
const env: EdgeEnv = {
  BACKEND_ORIGINS: "https://backend.example",
  API_SERVER_ORIGIN: "https://agent.example",
  PORTAL_HOSTS: "aomi.chat",
  PORTAL_UPSTREAM_ORIGIN: "https://portal-pages.example",
  PORTAL_TRUSTED_ORIGINS: LANDING,
  LANDING_HOSTS: "aomi.dev",
  LANDING_PAGES: {
    fetch: async () => {
      throw new Error("must not reach the Landing pages");
    },
  },
  BUILD_HOSTS: "aomi.build",
  AGENT_MCP_HOST: "mcp.aomi.chat",
};
// The route answers before any database, page or backend is reached.
const never: FetchLike = () => {
  throw new Error("must not forward");
};

const CONSENT = "__Host-aomi-analytics-consent=accepted";
const browser = { "sec-fetch-site": "same-origin", cookie: CONSENT };

/** A request as Cloudflare hands it to the Worker, `cf` included. */
function incoming(
  url: string,
  headers: Record<string, string> = browser,
  cf: Record<string, unknown> | null = {
    country: "DE",
    region: "Bavaria",
    regionCode: "BY",
    city: "Munich",
    postalCode: "80331",
    latitude: "48.13",
    longitude: "11.57",
    timezone: "Europe/Berlin",
    asn: 3320,
  },
  method = "GET",
): Request {
  const request = new Request(url, { method, headers });
  return cf ? Object.assign(request, { cf }) : request;
}

async function serve(request: Request) {
  const response = await handleRequest(request, env, never);
  return { response, body: await response.text() };
}

describe("country for analytics", () => {
  it.each([PORTAL, LANDING])(
    "gives a same-origin page on %s that accepted analytics its country alone",
    async (origin) => {
      const { response, body } = await serve(
        incoming(`${origin}${COUNTRY_PATH}`),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.has("access-control-allow-origin")).toBe(false);
      expect(JSON.parse(body)).toEqual({ country_code: "DE" });
      for (const value of [
        "Bavaria",
        "BY",
        "Munich",
        "80331",
        "48.13",
        "Europe",
        "3320",
      ])
        expect(body).not.toContain(value);
    },
  );

  it("accepts the page's own Origin and its local unprefixed cookie over HTTP", async () => {
    const withOrigin = await serve(
      incoming(`${PORTAL}${COUNTRY_PATH}`, { ...browser, origin: PORTAL }),
    );
    expect(JSON.parse(withOrigin.body)).toEqual({ country_code: "DE" });
    const local = countryResponse(
      incoming(`http://localhost:3000${COUNTRY_PATH}`, {
        "sec-fetch-site": "same-origin",
        cookie: "aomi-analytics-consent=accepted",
      }),
      { ...env, PORTAL_HOSTS: "localhost:3000" },
    )!;
    expect(await local.json()).toEqual({ country_code: "DE" });
  });

  it.each([
    ["no consent cookie", { "sec-fetch-site": "same-origin" }],
    [
      "a declined cookie",
      { ...browser, cookie: "__Host-aomi-analytics-consent=" },
    ],
    [
      "a cookie a sibling subdomain could set",
      { ...browser, cookie: "aomi-analytics-consent=accepted" },
    ],
    ["a bearer", { ...browser, authorization: "Bearer x" }],
    ["DPoP", { ...browser, authorization: "DPoP x" }],
    ["no Sec-Fetch-Site", { cookie: CONSENT }],
    ["a same-site page", { ...browser, "sec-fetch-site": "same-site" }],
    ["a cross-site page", { ...browser, "sec-fetch-site": "cross-site" }],
    ["a typed URL", { ...browser, "sec-fetch-site": "none" }],
    ["another trusted origin", { ...browser, origin: LANDING }],
    ["another site", { ...browser, origin: "https://evil.example" }],
  ])("tells a request with %s nothing", async (_, headers) => {
    const { response, body } = await serve(
      incoming(`${PORTAL}${COUNTRY_PATH}`, headers as Record<string, string>),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toBe("");
  });

  it.each([
    ["Cloudflare's unknown country", { country: "XX" }],
    ["Tor", { country: "T1" }],
    ["one letter", { country: "D" }],
    ["three letters", { country: "DEU" }],
    ["digits", { country: "12" }],
    ["a number", { country: 49 }],
    ["an empty code", { country: "" }],
    ["region and city only", { region: "Bavaria", city: "Munich" }],
    ["no metadata at all", null],
  ])("answers empty, never an error or a guess, for %s", async (_, cf) => {
    const { response, body } = await serve(
      incoming(`${PORTAL}${COUNTRY_PATH}`, browser, cf),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toBe("");
  });

  it("never takes the country, or an address, from a caller's headers", async () => {
    const spoofed = {
      ...browser,
      "cf-ipcountry": "US",
      "cf-connecting-ip": "203.0.113.7",
      "x-forwarded-for": "203.0.113.7",
      "x-real-ip": "203.0.113.7",
      "x-vercel-ip-country": "US",
    };
    const without = await serve(
      incoming(`${PORTAL}${COUNTRY_PATH}`, spoofed, null),
    );
    expect(without.response.status).toBe(204);
    expect(without.body).toBe("");
    const withCf = await serve(incoming(`${PORTAL}${COUNTRY_PATH}`, spoofed));
    expect(JSON.parse(withCf.body)).toEqual({ country_code: "DE" });
    expect(withCf.body).not.toContain("203.0.113.7");
  });

  it("normalizes Cloudflare's code to upper case", () => {
    expect(
      cloudflareCountry(incoming(PORTAL, browser, { country: "de" })),
    ).toBe("DE");
  });

  it.each(["POST", "OPTIONS"])("refuses %s instead of GET", async (method) => {
    const { response, body } = await serve(
      incoming(`${PORTAL}${COUNTRY_PATH}`, browser, null, method),
    );
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
    expect(body).toBe("");
  });

  it.each([
    ["the Build host", "https://aomi.build"],
    ["the headless API host", "https://api.aomi.dev"],
    ["the agent MCP host", "https://mcp.aomi.chat"],
  ])("is not served on %s", (_, origin) => {
    expect(
      countryResponse(incoming(`${origin}${COUNTRY_PATH}`), env),
    ).toBeNull();
  });

  it("leaves other paths alone", () => {
    for (const path of [
      "/api/analytics",
      "/api/analytics/country/x",
      "/api/analytics/countryx",
    ])
      expect(countryResponse(incoming(`${PORTAL}${path}`), env)).toBeNull();
  });
});
