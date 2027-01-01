#!/usr/bin/env node
// Deploy the edge Worker. wrangler.jsonc is one configuration for every
// environment; everything that differs per environment comes from the deploy
// environment: aomi-labs/release's deploy pipeline reads it from
// infra/cloudflare/edge-environments.json and its Terraform inventory and
// exports it before calling this script, so the same aomi revision deploys
// unchanged to staging, rc and production, and an older Worker build can never
// roll the fleet topology back.
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const TOPOLOGIES = ["staging", "rc", "production"];

// Origins: required, or optional where the environment runs that surface.
const REQUIRED_ORIGINS = ["BACKEND_ORIGINS", "API_SERVER_ORIGIN"];
const OPTIONAL_ORIGINS = [
  "PAYMENT_ORIGIN",
  "PORTAL_UPSTREAM_ORIGIN",
  "BUILD_UPSTREAM_ORIGIN",
  "MANAGER_ORIGIN",
];
// Per-environment settings, passed through when set.
const SETTINGS = [
  "PORTAL_HOSTS",
  "AGENT_MCP_HOST",
  "PORTAL_HOST_REDIRECTS",
  "PORTAL_TRUSTED_ORIGINS",
  "BETTER_AUTH_URL",
  "PRIVY_APP_ID",
  "AOMI_AUTH_DOMAIN",
  "AOMI_TRUSTED_ORIGINS",
  "BUILD_HOSTS",
  "BUILD_GITHUB_CLIENT_ID",
  "LANDING_HOSTS",
  "CORS_ALLOWED_HOST_PATTERNS",
  "POSTHOG_PROJECT_TOKEN",
];

const RC_IDENTITY = [
  "RC_OIDC_ACCOUNT_ID",
  "RC_OIDC_SUBJECT",
  "RC_OIDC_WORKFLOWS",
];

// The checked-in Hyperdrive binding is the local one. A deploy runs a generated
// copy of the config that binds the environment's Hyperdrive config instead
// (EDGE_HYPERDRIVE_ID), or none where the environment runs no portal. The rc
// config has no binding at all.
const LOCAL_HYPERDRIVE =
  '"hyperdrive": [{ "binding": "HYPERDRIVE", "id": "local" }],';
// Same for the KV namespace (EDGE_CACHE_ID). The cron only fills that store, so
// without one it is switched off; leaving the key out would keep an earlier one.
const LOCAL_CACHE =
  '"kv_namespaces": [{ "binding": "EDGE_CACHE", "id": "local" }],';
const DEPLOY_CONFIG = "wrangler.deploy.jsonc";

function value(name, env) {
  return (env[name] || "").trim();
}

function required(name, env) {
  const result = value(name, env);
  if (!result) throw new Error(`${name} must be set in the deploy environment`);
  return result;
}

function origins(name, raw) {
  for (const origin of raw.split(",").map((part) => part.trim())) {
    const url = new URL(origin);
    if (url.protocol !== "https:")
      throw new Error(`${name}: ${origin} is not https`);
  }
  return raw;
}

// A route is a host pattern with an optional path pattern, never a scheme.
function routes(raw) {
  const list = raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (list.length === 0)
    throw new Error("EDGE_ROUTES must name at least one route");
  for (const route of list) {
    if (!/^[a-z0-9*][a-z0-9.*-]*(\/\S*)?$/i.test(route))
      throw new Error(`EDGE_ROUTES: ${route} is not a route pattern`);
  }
  return list;
}

function portalHostRedirects(raw, portalHosts) {
  const hosts = new Set(
    (portalHosts ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
  );
  const dnsHost =
    /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
  const seen = new Set();
  for (const entry of raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)) {
    const separator = entry.indexOf("=");
    if (separator <= 0 || separator !== entry.lastIndexOf("="))
      throw new Error(
        "PORTAL_HOST_REDIRECTS entries must be host=https://origin",
      );
    const source = entry.slice(0, separator).trim().toLowerCase();
    if (!dnsHost.test(source) || hosts.has(source) || seen.has(source))
      throw new Error(
        `PORTAL_HOST_REDIRECTS source ${source} is not a distinct DNS host`,
      );
    let target;
    try {
      target = new URL(entry.slice(separator + 1).trim());
    } catch {
      throw new Error(
        `PORTAL_HOST_REDIRECTS target for ${source} is not an origin`,
      );
    }
    if (
      target.protocol !== "https:" ||
      target.username ||
      target.password ||
      target.port ||
      target.pathname !== "/" ||
      target.search ||
      target.hash ||
      !hosts.has(target.hostname.toLowerCase())
    )
      throw new Error(
        `PORTAL_HOST_REDIRECTS target for ${source} must be one canonical portal origin`,
      );
    seen.add(source);
  }
}

export function deployArgs(env = process.env) {
  const topology = required("EDGE_TOPOLOGY", env);
  if (!TOPOLOGIES.includes(topology))
    throw new Error(
      `EDGE_TOPOLOGY must be one of ${TOPOLOGIES.join(", ")}, not ${topology}`,
    );
  const name = required("EDGE_WORKER_NAME", env);
  for (const key of ["PORTAL_PAGES_SERVICE", "BUILD_PAGES_SERVICE", "BUILD_RUNNER_SERVICE", "LANDING_PAGES_SERVICE"])
    if (value(key, env) === name) throw new Error(`${key} must not target the Edge Worker itself`);
  const vars = { EDGE_TOPOLOGY: topology };
  for (const key of REQUIRED_ORIGINS)
    vars[key] = origins(key, required(key, env));
  for (const key of OPTIONAL_ORIGINS)
    if (value(key, env)) vars[key] = origins(key, value(key, env));
  for (const key of SETTINGS) if (value(key, env)) vars[key] = value(key, env);
  if (vars.PORTAL_HOST_REDIRECTS)
    portalHostRedirects(vars.PORTAL_HOST_REDIRECTS, vars.PORTAL_HOSTS);
  // The RC test identity (api/rc-oidc.ts) is configured for rc alone, all three or none.
  const present = RC_IDENTITY.filter((key) => value(key, env));
  if (present.length && topology !== "rc")
    throw new Error(`${present[0]} is only valid for the rc topology`);
  if (present.length && present.length !== RC_IDENTITY.length)
    throw new Error(`${RC_IDENTITY.join(", ")} must be set together`);
  for (const key of present) vars[key] = value(key, env);
  // The portal's account surface fails closed without its database and issuer;
  // a Landing host needs its page Worker.
  if (vars.PORTAL_HOSTS)
    for (const key of ["EDGE_HYPERDRIVE_ID", "BETTER_AUTH_URL"])
      required(key, env);
  if (
    vars.BETTER_AUTH_URL &&
    new URL(vars.BETTER_AUTH_URL).protocol !== "https:"
  )
    throw new Error("BETTER_AUTH_URL must use https");
  if (vars.LANDING_HOSTS) required("LANDING_PAGES_SERVICE", env);
  // Build's GitHub sign-in needs the environment's own one-shot App.
  if (vars.BUILD_HOSTS) required("BUILD_GITHUB_CLIENT_ID", env);
  const revision = env.EDGE_SOURCE_SHA;
  if (revision !== undefined && !/^[0-9a-f]{40}$/.test(revision))
    throw new Error("EDGE_SOURCE_SHA must be a full lowercase Git SHA");
  return [
    "wrangler",
    "deploy",
    "--config",
    DEPLOY_CONFIG,
    // The top-level config; `env.dev` is local only.
    "--env",
    "",
    "--name",
    name,
    ...(revision ? ["--tag", revision] : []),
    ...routes(required("EDGE_ROUTES", env)).flatMap((route) => [
      "--route",
      route,
    ]),
    ...Object.entries(vars).flatMap(([key, entry]) => [
      "--var",
      `${key}:${entry}`,
    ]),
  ];
}

/** The config a deploy runs: the checked-in one with the environment's Hyperdrive binding, or none. */
export function deployConfig(source, hyperdriveId, portalPagesService = "", buildPagesService = "", runnerService = "", landingPagesService = "", portalHosts = "", cacheId = "") {
  if (cacheId && !/^[0-9a-f]{32}$/.test(cacheId))
    throw new Error(`EDGE_CACHE_ID: ${cacheId} is not a KV namespace id`);
  source = cacheId
    ? source.replace(LOCAL_CACHE, LOCAL_CACHE.replace("local", cacheId))
    : source.replace(LOCAL_CACHE, "").replace(/"crons": \[.*?\]/, '"crons": []');
  // Local Wrangler must never call hosted inference. Only Portal deployments bind AI.
  if (portalPagesService || portalHosts) source = source.replace('"vars": {},', '"ai": { "binding": "AI" },\n  "vars": {},');
  const services = [];
  for (const [binding, service] of [["PORTAL_PAGES", portalPagesService], ["BUILD_PAGES", buildPagesService], ["BUILD_RUNNER", runnerService], ["LANDING_PAGES", landingPagesService]]) {
    if (!service) continue;
    if (!/^[a-zA-Z0-9_-]+$/.test(service)) throw new Error(`${binding}_SERVICE must be a Worker service name`);
    services.push({ binding, service });
  }
  if (services.length) {
    const marker = '"vars": {},';
    if (!source.includes(marker)) throw new Error("Worker config has no service insertion point");
    source = source.replace(marker, `"services": ${JSON.stringify(services)},\n  ${marker}`);
  }
  if (!source.includes(LOCAL_HYPERDRIVE)) {
    if (hyperdriveId)
      throw new Error(
        "EDGE_HYPERDRIVE_ID is set, but this Worker config has no Hyperdrive binding",
      );
    return source;
  }
  if (hyperdriveId && !/^[0-9a-f]{32}$/.test(hyperdriveId))
    throw new Error(
      `EDGE_HYPERDRIVE_ID: ${hyperdriveId} is not a Hyperdrive config id`,
    );
  const binding = hyperdriveId
    ? LOCAL_HYPERDRIVE.replace('"local"', `"${hyperdriveId}"`)
    : "";
  return source.replace(LOCAL_HYPERDRIVE, binding);
}

export function deploy(env = process.env) {
  const output = resolve(ROOT, DEPLOY_CONFIG);
  try {
    const args = deployArgs(env);
    // rc alone binds the replay Durable Object; see wrangler.rc.jsonc.
    const source = value("EDGE_TOPOLOGY", env) === "rc" ? "wrangler.rc.jsonc" : "wrangler.jsonc";
    writeFileSync(output, deployConfig(readFileSync(resolve(ROOT, source), "utf8"), value("EDGE_HYPERDRIVE_ID", env), value("PORTAL_PAGES_SERVICE", env), value("BUILD_PAGES_SERVICE", env), value("BUILD_RUNNER_SERVICE", env), value("LANDING_PAGES_SERVICE", env), value("PORTAL_HOSTS", env), value("EDGE_CACHE_ID", env)));
    if (value("PORTAL_HOSTS", env) && !value("EDGE_CACHE_ID", env))
      console.warn("::warning::EDGE_CACHE_ID is not set: onboarding shows no stories in this environment");
    return spawnSync("pnpm", args, { cwd: ROOT, stdio: "inherit", env }).status ?? 1;
  } catch (error) {
    console.error(error.message);
    return 1;
  } finally {
    rmSync(output, { force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(deploy());
}
