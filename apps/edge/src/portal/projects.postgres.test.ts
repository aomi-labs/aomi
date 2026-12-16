// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import { getPool, withDatabase } from "@aomi-labs/account";
import { expect, it } from "vitest";
import { projects } from "./projects";
const url = process.env.AOMI_AUTH_TEST_DATABASE_URL;
// skip-reason: CI supplies a disposable local PostgreSQL database.
it.skipIf(!url || !["localhost", "127.0.0.1"].includes(new URL(url).hostname))(
  "rotates the key in place, stores only its hash and scopes all operations to the owner",
  async () => {
    const schema = "projects_" + randomUUID().replaceAll("-", "");
    const target = new URL(url!);
    target.searchParams.set("options", "-csearch_path=" + schema);
    await withDatabase(target.href, async () => {
      const pool = getPool();
      await pool.query("CREATE SCHEMA " + schema);
      try {
        await pool.query(
          `CREATE TABLE users (id text PRIMARY KEY);
          INSERT INTO users VALUES ('a'),('b');
          CREATE TABLE build_projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    key_hash text UNIQUE CHECK (key_hash ~ '^[0-9a-f]{64}$'),
    daily_microusd bigint NOT NULL CHECK (daily_microusd BETWEEN 1 AND 9007199254740991),
    created_at timestamptz NOT NULL DEFAULT now(),
    rotated_at timestamptz,
    revoked_at timestamptz,
    CHECK ((key_hash IS NULL) = (revoked_at IS NOT NULL))
);
CREATE INDEX build_projects_by_owner ON build_projects(owner_id);
ALTER TABLE build_projects ENABLE ROW LEVEL SECURITY;`,
        );
        const call = async (owner: string, body?: object) =>
          projects(
            new Request(
              "https://aomi.chat/api/developer/projects",
              body
                ? {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify(body),
                  }
                : {},
            ),
            owner,
          );
        const response = await call("a", {
          action: "create",
          name: "API",
          daily_microusd: "1000000",
        });
        expect(response.status).toBe(201);
        const created = (await response.json()) as {
          key: string;
          project: { id: string };
        };
        const id = created.project.id;
        const stored = (await pool.query("SELECT * FROM build_projects"))
          .rows[0];
        expect(stored.key_hash).toBe(
          createHash("sha256").update(created.key).digest("hex"),
        );
        expect(JSON.stringify(stored)).not.toContain(created.key);
        expect(await (await call("b")).json()).toEqual({ projects: [] });
        expect((await call("b", { action: "rotate", id })).status).toBe(404);
        expect((await call("b", { action: "revoke", id })).status).toBe(404);
        const rotated = (await (
          await call("a", { action: "rotate", id })
        ).json()) as typeof created;
        expect(rotated.project.id).toBe(id);
        expect(rotated.key).not.toBe(created.key);
        expect(await (await call("a")).text()).not.toContain("aomi_pk_");
        expect((await call("a", { action: "revoke", id })).status).toBe(200);
        expect((await call("a", { action: "rotate", id })).status).toBe(404);
        expect(
          (await pool.query("SELECT key_hash FROM build_projects")).rows[0]
            .key_hash,
        ).toBeNull();
      } finally {
        await pool.query("DROP SCHEMA " + schema + " CASCADE");
      }
    });
  },
);
