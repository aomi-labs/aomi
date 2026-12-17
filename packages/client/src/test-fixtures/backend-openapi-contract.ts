import { expect } from "vitest";
import { AOMI_AUTH_CLASSES, AOMI_BACKEND_ENDPOINTS } from "./routes";
import type { AomiAuthClass, AomiHttpMethod } from "./routes";

type OpenApiOperation = {
  "x-aomi-auth"?: unknown;
};

export type OpenApiDocument = {
  paths?: Record<
    string,
    Partial<Record<Lowercase<AomiHttpMethod>, OpenApiOperation>>
  >;
};

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

export function expectRouteContract(openApi: OpenApiDocument) {
  const backendRoutes = routeContractFromOpenApi(openApi);
  const clientRoutes = routeContractFromClientManifest();

  expect(clientRoutes).toEqual(backendRoutes);
  expect(clientRoutes).toContain("GET /api/account [account]");
  expect(clientRoutes).not.toContain("GET /api/account [account_token]");
  expect(clientRoutes.some((route) => route.includes(" account_token"))).toBe(
    false,
  );
  expect(clientRoutes.some((route) => route.includes("/api/settings/"))).toBe(
    false,
  );
  expect(clientRoutes.some((route) => route.includes("/api/control/"))).toBe(
    false,
  );
}

export function expectLiveRouteContract(openApi: OpenApiDocument) {
  const backendRoutes = routeContractFromOpenApi(openApi);
  const clientRoutes = routeContractFromClientManifest();
  const clientRouteSet = new Set(clientRoutes);
  const missingFromClient = backendRoutes.filter(
    (route) => !clientRouteSet.has(route),
  );

  expect(missingFromClient).toEqual([]);
  expect(clientRoutes).toContain("GET /api/account [account]");
  expect(clientRoutes).not.toContain("GET /api/account [account_token]");
  expect(clientRoutes.some((route) => route.includes(" account_token"))).toBe(
    false,
  );
  expect(clientRoutes.some((route) => route.includes("/api/settings/"))).toBe(
    false,
  );
  expect(clientRoutes.some((route) => route.includes("/api/control/"))).toBe(
    false,
  );
}

// A client may go to npm latest only once production serves every route it calls.
export function expectServedRouteContract(openApi: OpenApiDocument) {
  const served = new Set(routeContractFromOpenApi(openApi));
  const notServed = routeContractFromClientManifest().filter(
    (route) => !served.has(route),
  );
  expect(notServed).toEqual([]);
}

function routeContractFromClientManifest() {
  return AOMI_BACKEND_ENDPOINTS.map(
    ({ method, path, auth }) =>
      `${method} ${openApiPath(path)} ${authLabel(auth)}`,
  ).sort();
}

export function routeContractFromOpenApi(openApi: OpenApiDocument) {
  const routes: string[] = [];

  for (const [path, pathItem] of Object.entries(openApi.paths ?? {})) {
    for (const method of HTTP_METHODS) {
      const operation =
        pathItem[method.toLowerCase() as Lowercase<AomiHttpMethod>];
      if (!operation) {
        continue;
      }

      const auth = operation["x-aomi-auth"];
      expect(isAomiAuthList(auth), `${method} ${path} x-aomi-auth`).toBe(true);
      if (!isAomiAuthList(auth)) {
        throw new Error(
          `${method} ${path} has an invalid x-aomi-auth contract`,
        );
      }
      routes.push(`${method} ${path} ${authLabel(auth)}`);
    }
  }

  return routes.sort();
}

function openApiPath(path: string) {
  return path.replaceAll(/:([A-Za-z0-9_]+)/g, "{$1}");
}

function authLabel(auth: readonly AomiAuthClass[]) {
  return `[${auth.join(", ")}]`;
}

function isAomiAuthList(value: unknown): value is readonly AomiAuthClass[] {
  return Array.isArray(value) && value.every(isAomiAuthClass);
}

function isAomiAuthClass(value: unknown): value is AomiAuthClass {
  return (AOMI_AUTH_CLASSES as readonly unknown[]).includes(value);
}
