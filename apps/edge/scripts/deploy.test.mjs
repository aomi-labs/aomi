// @vitest-environment node
import { readFileSync } from "node:fs";
import ts from "typescript";

import { describe, expect, it } from "vitest";

import { deployArgs, deployConfig } from "./deploy.mjs";

const staging = {
  EDGE_TOPOLOGY: "staging",
  EDGE_WORKER_NAME: "aomi-edge-staging",
  EDGE_ROUTES: "api-staging.aomi.dev/*, staging.aomi.chat/api/*",
  BACKEND_ORIGINS: "https://b1.example, https://b2.example",
  API_SERVER_ORIGIN: "https://agent.example",
};

describe("edge deploy script", () => {
  it("tags a released Worker with the exact source revision", () => {
    const sha = "ab".repeat(20);
    const args = deployArgs({ ...staging, EDGE_SOURCE_SHA: sha });
    expect(args.slice(args.indexOf("--tag"), args.indexOf("--tag") + 2)).toEqual(["--tag", sha]);
    expect(deployArgs(staging)).not.toContain("--tag");
    for (const invalid of ["", "main", sha.toUpperCase(), sha.slice(1)])
      expect(() => deployArgs({ ...staging, EDGE_SOURCE_SHA: invalid })).toThrow(/EDGE_SOURCE_SHA/);
  });

  it("binds AI for HTTP Portal hosts without binding a Pages service", () => {
    const source = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
    const bound = deployConfig(source, "", "", "", "", "", "portal.example");
    const config = ts.parseConfigFileTextToJson("wrangler.jsonc", bound).config;
    expect(config.ai).toEqual({ binding: "AI" });
    expect(config.services).toBeUndefined();
    expect(deployConfig(source, "")).not.toContain('"ai":');
  });

  it("binds the private Build, Portal and Landing Workers together", () => {
    const source = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
    const bound = deployConfig(source, "", "aomi-portal-staging", "aomi-build-staging", "", "aomi-landing-staging");
    expect(ts.parseConfigFileTextToJson("wrangler.jsonc", bound).config.services).toEqual([
      { binding: "PORTAL_PAGES", service: "aomi-portal-staging" },
      { binding: "BUILD_PAGES", service: "aomi-build-staging" },
      { binding: "LANDING_PAGES", service: "aomi-landing-staging" },
    ]);
    expect(() => deployArgs({ ...staging, LANDING_PAGES_SERVICE: staging.EDGE_WORKER_NAME })).toThrow(/itself/);
  });

  it("binds the Portal page Worker without changing unrelated bindings", () => {
    const source = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
    const id = "9b2f30980123456789abcdef01234567";
    const bound = deployConfig(source, id, "aomi-portal-staging");
    expect(ts.parseConfigFileTextToJson("wrangler.jsonc", bound).config.ai).toEqual({binding:"AI"});
    expect(ts.parseConfigFileTextToJson("wrangler.jsonc", source).config.ai).toBeUndefined();
    expect(ts.parseConfigFileTextToJson("wrangler.jsonc", bound).config.services).toEqual([
      { binding: "PORTAL_PAGES", service: "aomi-portal-staging" },
    ]);
    expect(bound).toContain(id);
    expect(deployConfig(source, id)).not.toContain('"services":');
    expect(() => deployConfig(source, id, "https://staging.aomi.chat")).toThrow(/Worker service name/);
    expect(() => deployArgs({ ...staging, PORTAL_PAGES_SERVICE: staging.EDGE_WORKER_NAME })).toThrow(/itself/);
  });

  it("passes provider settings to the deployed Worker", () => {
    const providers = {
      PRIVY_APP_ID: "privy-fixture",
    };
    const args = deployArgs({ ...staging, ...providers });
    for (const [name, value] of Object.entries(providers)) {
      expect(args).toContain(`${name}:${value}`);
    }
  });

  it("deploys the one configuration under the environment's name, routes and vars", () => {
    expect(
      deployArgs({
        ...staging,
        PAYMENT_ORIGIN: "https://payment.example",
        PORTAL_UPSTREAM_ORIGIN: "https://chat-portal.vercel.example",
        BUILD_UPSTREAM_ORIGIN: "https://build.vercel.example",
        MANAGER_ORIGIN: "https://manager.example",
        PORTAL_HOSTS: "staging.aomi.chat",
        BETTER_AUTH_URL: "https://staging.aomi.chat",
        EDGE_HYPERDRIVE_ID: "9b2f30980123456789abcdef01234567",
        CORS_ALLOWED_HOST_PATTERNS: "*.aomi.dev,api-staging.aomi.dev",
      }),
    ).toEqual([
      "wrangler",
      "deploy",
      "--config",
      "wrangler.deploy.jsonc",
      "--env",
      "",
      "--name",
      "aomi-edge-staging",
      "--route",
      "api-staging.aomi.dev/*",
      "--route",
      "staging.aomi.chat/api/*",
      "--var",
      "EDGE_TOPOLOGY:staging",
      "--var",
      "BACKEND_ORIGINS:https://b1.example, https://b2.example",
      "--var",
      "API_SERVER_ORIGIN:https://agent.example",
      "--var",
      "PAYMENT_ORIGIN:https://payment.example",
      "--var",
      "PORTAL_UPSTREAM_ORIGIN:https://chat-portal.vercel.example",
      "--var",
      "BUILD_UPSTREAM_ORIGIN:https://build.vercel.example",
      "--var",
      "MANAGER_ORIGIN:https://manager.example",
      "--var",
      "PORTAL_HOSTS:staging.aomi.chat",
      "--var",
      "BETTER_AUTH_URL:https://staging.aomi.chat",
      "--var",
      "CORS_ALLOWED_HOST_PATTERNS:*.aomi.dev,api-staging.aomi.dev",
    ]);
  });

  it("requires Build's GitHub client id wherever Build is served", () => {
    expect(() => deployArgs({ ...staging, BUILD_HOSTS: "staging.aomi.build" })).toThrow(/BUILD_GITHUB_CLIENT_ID must be set/);
    const args = deployArgs({ ...staging, BUILD_HOSTS: "staging.aomi.build", BUILD_GITHUB_CLIENT_ID: "Iv23client" });
    expect(args).toContain("BUILD_GITHUB_CLIENT_ID:Iv23client");
  });

  it("leaves unset settings to the Worker's defaults", () => {
    const args = deployArgs({ ...staging, PORTAL_HOSTS: "  ", BUILD_HOSTS: "" });
    expect(args.join(" ")).not.toMatch(/PORTAL_HOSTS|BUILD_HOSTS|MANAGER_ORIGIN/);
  });

  it("never deploys the local Build dev sign-in", () => {
    const args = deployArgs({ ...staging, BUILD_DEV_SIGN_IN: "9900303:p3-review" });
    expect(args.join(" ")).not.toContain("BUILD_DEV_SIGN_IN");
  });

  it("refuses a deploy without its environment record or with a non-https origin", () => {
    expect(() => deployArgs({})).toThrow(/EDGE_TOPOLOGY must be set/);
    expect(() => deployArgs({ ...staging, EDGE_TOPOLOGY: "preview" })).toThrow(/must be one of/);
    expect(() => deployArgs({ ...staging, EDGE_WORKER_NAME: "" })).toThrow(/EDGE_WORKER_NAME must be set/);
    expect(() => deployArgs({ ...staging, EDGE_ROUTES: " , " })).toThrow(/at least one route/);
    expect(() => deployArgs({ ...staging, EDGE_ROUTES: "https://api.aomi.dev/*" })).toThrow(/not a route pattern/);
    expect(() => deployArgs({ ...staging, BACKEND_ORIGINS: "" })).toThrow(/BACKEND_ORIGINS must be set/);
    expect(() => deployArgs({ ...staging, BACKEND_ORIGINS: "http://b1.example" })).toThrow(/not https/);
    expect(() => deployArgs({ ...staging, MANAGER_ORIGIN: "http://manager.example" })).toThrow(/not https/);
    expect(() => deployArgs({ ...staging, PORTAL_HOSTS: "staging.aomi.chat" })).toThrow(/EDGE_HYPERDRIVE_ID must be set/);
    expect(() => deployArgs({ ...staging, LANDING_HOSTS: "aomi.dev" })).toThrow(/LANDING_PAGES_SERVICE must be set/);
  });

  it("rejects malformed or insecure Portal issuers before deployment", () => {
    const portal = { ...staging, PORTAL_HOSTS: "staging.aomi.chat", EDGE_HYPERDRIVE_ID: "9b2f30980123456789abcdef01234567" };
    for (const BETTER_AUTH_URL of ["not-a-url", "http://staging.aomi.chat"])
      expect(() => deployArgs({ ...portal, BETTER_AUTH_URL })).toThrow();
    expect(deployArgs({ ...portal, BETTER_AUTH_URL: "https://staging.aomi.chat" }))
      .toContain("BETTER_AUTH_URL:https://staging.aomi.chat");
  });

  it("permits only exact HTTPS portal redirects into the canonical portal host", () => {
    const portal = { ...staging, PORTAL_HOSTS: "staging.aomi.chat", BETTER_AUTH_URL: "https://staging.aomi.chat", EDGE_HYPERDRIVE_ID: "9b2f30980123456789abcdef01234567" };
    expect(deployArgs({ ...portal, PORTAL_HOST_REDIRECTS: "chat-staging.aomi.dev=https://staging.aomi.chat" }))
      .toContain("PORTAL_HOST_REDIRECTS:chat-staging.aomi.dev=https://staging.aomi.chat");
    for (const redirects of [
      "chat-staging.aomi.dev=http://staging.aomi.chat",
      "chat-staging.aomi.dev=https://evil.example",
      "chat-staging.aomi.dev=https://staging.aomi.chat/path",
      "staging.aomi.chat=https://staging.aomi.chat",
      "chat-staging.aomi.dev=https://staging.aomi.chat?query=1",
      "chat-staging.aomi.dev=https://staging.aomi.chat,chat-staging.aomi.dev=https://staging.aomi.chat",
    ]) expect(() => deployArgs({ ...portal, PORTAL_HOST_REDIRECTS: redirects })).toThrow();
  });

  it("binds the environment's Hyperdrive config, or none where no portal runs", () => {
    const source = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
    const parse = (text) => ts.parseConfigFileTextToJson("wrangler.jsonc", text).config;
    const id = "9b2f30980123456789abcdef01234567";
    expect(parse(deployConfig(source, id)).hyperdrive).toEqual([{ binding: "HYPERDRIVE", id }]);
    expect(parse(deployConfig(source, "")).hyperdrive).toBeUndefined();
    expect(() => deployConfig(source, "local; rm -rf")).toThrow(/not a Hyperdrive config id/);
    // rc binds its own Hyperdrive config once it serves the ChatRC portal, and none before.
    const rc = readFileSync(new URL("../wrangler.rc.jsonc", import.meta.url), "utf8");
    expect(parse(deployConfig(rc, id)).hyperdrive).toEqual([{ binding: "HYPERDRIVE", id }]);
    expect(parse(deployConfig(rc, "")).hyperdrive).toBeUndefined();
  });

  it("binds the environment's KV namespace with the cron, or neither", () => {
    const id = "9b2f30980123456789abcdef01234567";
    for (const name of ["wrangler.jsonc", "wrangler.rc.jsonc"]) {
      const source = readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
      const deployed = (cacheId) =>
        ts.parseConfigFileTextToJson(name, deployConfig(source, "", "", "", "", "", "", cacheId)).config;
      expect(deployed(id)).toMatchObject({
        kv_namespaces: [{ binding: "EDGE_CACHE", id }],
        triggers: { crons: ["*/20 * * * *"] },
      });
      expect(deployed("").kv_namespaces).toBeUndefined();
      expect(deployed("").triggers).toEqual({ crons: [] });
      expect(() => deployed("local")).toThrow(/not a KV namespace id/);
    }
  });

  it("passes the RC test identity to the rc topology only, and only as a complete set", () => {
    const rc = { ...staging, EDGE_TOPOLOGY: "rc", EDGE_WORKER_NAME: "aomi-edge-rc", EDGE_ROUTES: "api-rc.aomi.dev/*" };
    const identity = {
      RC_OIDC_ACCOUNT_ID: "acct-1",
      RC_OIDC_SUBJECT: "repo:o/r:environment:rc",
      RC_OIDC_WORKFLOWS: "o/r/.github/workflows/w.yml@refs/heads/main",
    };
    const args = deployArgs({ ...rc, ...identity });
    expect(args).toContain("RC_OIDC_SUBJECT:repo:o/r:environment:rc");
    expect(args).toContain("RC_OIDC_ACCOUNT_ID:acct-1");
    expect(() => deployArgs({ ...staging, ...identity })).toThrow(/only valid for the rc topology/);
    expect(() => deployArgs({ ...rc, RC_OIDC_ACCOUNT_ID: "acct-1" })).toThrow(/must be set together/);
    expect(deployArgs(rc).join(" ")).not.toContain("RC_OIDC");
  });
});

// RC has only a binding/migration overlay. Any shared setting change must land
// in both files; deployment runs these tests before publishing the Worker.
it("keeps the RC overlay equal to the shared config and migrations RC-only", () => {
  const read = (name) => ts.parseConfigFileTextToJson(name, readFileSync(new URL(`../${name}`, import.meta.url), "utf8")).config;
  const shared = read("wrangler.jsonc");
  const { durable_objects, migrations, ...rc } = read("wrangler.rc.jsonc");
  expect(rc).toEqual(shared);
  expect(shared.durable_objects).toBeUndefined();
  expect(shared.migrations).toBeUndefined();
  expect(durable_objects.bindings).toEqual([{ name: "RC_OIDC_REPLAY", class_name: "RcReplayStore" }]);
  expect(migrations).toEqual([{ tag: "rc-replay-1", new_sqlite_classes: ["RcReplayStore"] }]);
});
