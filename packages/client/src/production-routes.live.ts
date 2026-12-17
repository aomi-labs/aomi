import { expect, it } from "vitest";
import {
  expectServedRouteContract,
  type OpenApiDocument,
} from "./test-fixtures/backend-openapi-contract";

// Production publishes its routes in two specs: the backend's and the manager's.
const SPECS = ["/api/openapi.json", "/api/manager/openapi.json"];

it("is served by the explicitly selected live backend", async () => {
  const base = process.env.AOMI_SERVED_ROUTES_BASE_URL;
  if (!base) {
    throw new Error(
      "AOMI_SERVED_ROUTES_BASE_URL is required for the served-routes lane",
    );
  }
  const specs = await Promise.all(
    SPECS.map((path) => fetchSpec(new URL(path, base))),
  );
  const paths: NonNullable<OpenApiDocument["paths"]> = {};
  for (const spec of specs)
    for (const [path, item] of Object.entries(spec.paths ?? {}))
      paths[path] = { ...paths[path], ...item };
  expectServedRouteContract({ paths });
}, 35_000);

async function fetchSpec(url: URL): Promise<OpenApiDocument> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  expect(response.ok, `${url} answered ${response.status}`).toBe(true);
  return (await response.json()) as OpenApiDocument;
}
