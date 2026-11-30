// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { describe, expect, it } from "vitest";

const connectionString = process.env.AOMI_AUTH_TEST_DATABASE_URL;
const enabled = Boolean(
  connectionString && process.env.AOMI_TEST_DATABASE_DISPOSABLE === "1",
);
const migration = readFileSync(
  new URL(
    "./migrations/20261117160000_agent_mcp_resources.sql",
    import.meta.url,
  ),
  "utf8",
);

/** Runs `source` in its own session; each returned row is one line of `|`-joined values. */
async function sql(source: string): Promise<string> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const results = [await client.query(source)].flat();
    return results
      .flatMap((result) =>
        (result.rows ?? []).map((row) => `${Object.values(row).join("|")}\n`),
      )
      .join("");
  } finally {
    await client.end();
  }
}

async function fixture(run: (schema: string) => Promise<void>) {
  const schema = `fe_oauth_${randomUUID().replaceAll("-", "")}`;
  await sql(`create schema ${schema}; set search_path to ${schema};
    create table agents (publisher text, name text);
    insert into agents values ('aomi', 'world');
    create table ba_oauth_resources (
      id text primary key, identifier text unique, name text, access_token_ttl integer,
      refresh_token_ttl integer, signing_algorithm text, signing_key_id text,
      allowed_scopes jsonb, custom_claims jsonb, dpop_bound_access_tokens_required boolean,
      disabled boolean, created_at timestamptz, updated_at timestamptz,
      policy_version integer, metadata jsonb);
    insert into ba_oauth_resources (id, identifier, name, allowed_scopes) values
      ('old', 'https://portal.test/v1/apps/world/mcp', 'World MCP', '["agent:read"]'),
      ('new', 'https://portal.test/v1/agents/aomi%2Fworld/mcp', 'Canonical MCP', '["agent:read"]');
    create table ba_oauth_client_resources (id text primary key, client_id text,
      resource_id text references ba_oauth_resources(identifier), unique(client_id, resource_id));
    insert into ba_oauth_client_resources values
      ('old-link', 'client', 'https://portal.test/v1/apps/world/mcp'),
      ('new-link', 'client', 'https://portal.test/v1/agents/aomi%2Fworld/mcp');
    ${["consents", "access_tokens", "refresh_tokens", "device_codes"]
      .map(
        (table) => `
      create table ba_oauth_${table} (id text primary key, token text, resources jsonb);
      insert into ba_oauth_${table} values ('grant', 'opaque-fixture', '["https://portal.test/v1/apps/world/mcp","https://portal.test/v1/agent/mcp"]'), ('empty', '', '[]'), ('null', '', null);`,
      )
      .join("")}
  `);
  try {
    await run(schema);
  } finally {
    await sql(`drop schema ${schema} cascade;`);
  }
}

// skip-reason: Requires the explicitly marked disposable PostgreSQL fixture; CI's Packages job provides it.
describe.skipIf(!enabled)("hosted MCP resource migration", () => {
  it("preserves grants and opaque tokens, resolves duplicate links, and is idempotent", async () => {
    await fixture(async (schema) => {
      await sql(`set search_path to ${schema}; ${migration}`);
      await sql(`set search_path to ${schema}; ${migration}`);
      const rows = await sql(`set search_path to ${schema};
        select count(*) from ba_oauth_resources where identifier like '%/v1/apps/%';
        select count(*) from ba_oauth_client_resources;
        select name from ba_oauth_resources;
        ${["consents", "access_tokens", "refresh_tokens", "device_codes"].map((table) => `select token || ':' || resources::text from ba_oauth_${table} where id = 'grant';`).join("")}
      `);
      expect(rows).toContain("0\n1\nCanonical MCP\n");
      expect(rows.match(/opaque-fixture:/g)).toHaveLength(4);
      expect(rows).toContain(
        '"https://portal.test/v1/agents/aomi%2Fworld/mcp", "https://portal.test/v1/agent/mcp"',
      );
    });
  });
  it("refuses ambiguous old names without moving their grants", async () => {
    await fixture(async (schema) => {
      await sql(
        `set search_path to ${schema}; insert into agents values ('bob', 'world');`,
      );
      await expect(
        sql(`set search_path to ${schema}; ${migration}`),
      ).rejects.toThrow();
      expect(
        await sql(
          `set search_path to ${schema}; select count(*) from ba_oauth_client_resources where resource_id = 'https://portal.test/v1/apps/world/mcp';`,
        ),
      ).toContain("1\n");
    });
  });
});
