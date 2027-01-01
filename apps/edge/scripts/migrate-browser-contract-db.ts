import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { getMigrations } from "better-auth/db/migration";
import { createAuth } from "@aomi-labs/account/better-auth";

const edgeRequire = createRequire(import.meta.url);
const accountRequire = createRequire(edgeRequire.resolve("@aomi-labs/account"));
const { Pool } = accountRequire("pg") as {
  Pool: new (input: { connectionString: string }) => {
    query(
      sql: string,
      values?: unknown[],
    ): Promise<{
      rowCount: number | null;
      rows: unknown[];
    }>;
    end(): Promise<void>;
  };
};

async function main() {
  if (process.env.AOMI_TEST_DATABASE_DISPOSABLE !== "1") {
    throw new Error(
      "Browser contract migrations require a disposable database",
    );
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const schemaPath = fileURLToPath(
      new URL(
        "../../../tests/e2e/fixtures/canonical-account-schema.sql",
        import.meta.url,
      ),
    );
    await pool.query(await readFile(schemaPath, "utf8"));
    const migrations = await getMigrations(createAuth(process.env).options);
    await migrations.runMigrations();
    await pool.query(
      await readFile(
        edgeRequire.resolve("@aomi-labs/account/rate-limits.sql"),
        "utf8",
      ),
    );
    const required = (await pool.query(
      `select table_name
         from information_schema.tables
        where table_schema = 'public'
          and table_name = any($1::text[])
        order by table_name`,
      [
        [
          "auth_providers",
          "ba_accounts",
          "ba_sessions",
          "ba_users",
          "ba_verifications",
          "ba_wallet_addresses",
          "operating_accounts",
          "public_keys",
          "rate_limits",
          "users",
        ],
      ],
    )) as { rowCount: number | null; rows: Array<{ table_name: string }> };
    if (required.rowCount !== 10) {
      throw new Error(
        `Browser contract schema incomplete: ${required.rows
          .map((row) => row.table_name)
          .join(",")}`,
      );
    }
    const publicKeyTimestamps = (await pool.query(
      `select column_name
         from information_schema.columns
        where table_schema = 'public'
          and table_name = 'public_keys'
          and column_name = any($1::text[])
        order by column_name`,
      [["created_at", "updated_at"]],
    )) as { rowCount: number | null; rows: Array<{ column_name: string }> };
    if (publicKeyTimestamps.rowCount !== 2) {
      throw new Error(
        `Browser contract public_keys schema incomplete: ${publicKeyTimestamps.rows
          .map((row) => row.column_name)
          .join(",")}`,
      );
    }
    const bindings = await pool.query(
      `select 1 from information_schema.columns
        where table_schema = 'public' and (
          (table_name = 'agent_wallets' and column_name in ('subject', 'provider', 'provider_instance'))
          or (table_name = 'agent_wallet_keys' and column_name = 'resource_id'))`,
    );
    if (bindings.rowCount !== 4)
      throw new Error("Browser contract agent wallet bindings incomplete");
    console.log("Browser contract account and Better Auth schemas ready");
  } finally {
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
