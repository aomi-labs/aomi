import { getPool } from "@aomi-labs/account";

const columns = "id,name,daily_microusd,created_at,revoked_at";
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const reply = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: { "cache-control": "private, no-store" },
  });

/** Only the first-party Portal session reaches this handler. Secrets are returned once. */
export async function projects(request: Request, owner: string) {
  const db = getPool();
  if (request.method === "GET") {
    const result = await db.query(
      `SELECT ${columns} FROM build_projects WHERE owner_id=$1 ORDER BY created_at DESC`,
      [owner],
    );
    return reply({ projects: result.rows });
  }
  if (request.method !== "POST")
    return reply({ code: "method_not_allowed" }, 405);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return reply({ code: "invalid_request" }, 400);
  const input = (await request.json().catch(() => null)) as {
    action?: string;
    id?: string;
    name?: string;
    daily_microusd?: string;
  } | null;
  const invalid = () => reply({ code: "invalid_request" }, 400);
  if (!input || !["create", "rotate", "revoke"].includes(input.action ?? ""))
    return invalid();
  if (
    input.action !== "create" &&
    (typeof input.id !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(input.id))
  )
    return invalid();
  const missing = () => reply({ code: "project_not_found" }, 404);
  if (input.action === "revoke") {
    const result = await db.query(
      `UPDATE build_projects SET revoked_at=now(),key_hash=NULL WHERE id=$1 AND owner_id=$2 AND revoked_at IS NULL RETURNING ${columns}`,
      [input.id, owner],
    );
    return result.rowCount ? reply({ project: result.rows[0] }) : missing();
  }
  const key = "aomi_pk_" + hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
    ),
  );
  if (input.action === "rotate") {
    const result = await db.query(
      `UPDATE build_projects SET key_hash=$3,rotated_at=now() WHERE id=$1 AND owner_id=$2 AND revoked_at IS NULL RETURNING ${columns}`,
      [input.id, owner, hash],
    );
    return result.rowCount
      ? reply({ project: result.rows[0], key })
      : missing();
  }
  const name = typeof input.name === "string" && input.name.trim();
  const limit = input.daily_microusd;
  if (
    !name ||
    name.length > 80 ||
    typeof limit !== "string" ||
    !/^[1-9][0-9]{0,15}$/.test(limit) ||
    !Number.isSafeInteger(Number(limit))
  )
    return invalid();
  const result = await db.query(
    `INSERT INTO build_projects(owner_id,name,daily_microusd,key_hash) VALUES ($1,$2,$3,$4) RETURNING ${columns}`,
    [owner, name, limit, hash],
  );
  return reply({ project: result.rows[0], key }, 201);
}
