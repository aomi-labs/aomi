import { expect } from "vitest";
import backendOpenApiFixture from "./backend-openapi.json";
import { AOMI_AUTH_CLASSES } from "./routes";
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

export function expectCurrentRouteNames(routes: string[]) {
  expect(routes).toContain("GET /api/account [account]");
  expect(routes).not.toContain("GET /api/account [account_token]");
  expect(routes.some((route) => route.includes(" account_token"))).toBe(false);
  expect(routes.some((route) => route.includes("/api/settings/"))).toBe(false);
  expect(routes.some((route) => route.includes("/api/control/"))).toBe(false);
}

export function expectLiveRouteContract(openApi: OpenApiDocument) {
  const backendRoutes = routeContractFromOpenApi(openApi);
  const clientRoutes = clientRouteContract();
  const clientRouteSet = new Set(clientRoutes);
  const missingFromClient = backendRoutes.filter(
    (route) => !clientRouteSet.has(route),
  );

  expect(missingFromClient).toEqual([]);
  expectCurrentRouteNames(clientRoutes);
}

// A client may go to npm latest only once production serves every route it calls.
export function expectServedRouteContract(openApi: OpenApiDocument) {
  const served = new Set(routeContractFromOpenApi(openApi));
  const notServed = clientRouteContract().filter((route) => !served.has(route));
  expect(notServed).toEqual([]);
}

export function clientRouteContract() {
  return routeContractFromOpenApi(backendOpenApiFixture as OpenApiDocument);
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

function authLabel(auth: readonly AomiAuthClass[]) {
  return `[${auth.join(", ")}]`;
}

function isAomiAuthList(value: unknown): value is readonly AomiAuthClass[] {
  return Array.isArray(value) && value.every(isAomiAuthClass);
}

function isAomiAuthClass(value: unknown): value is AomiAuthClass {
  return (AOMI_AUTH_CLASSES as readonly unknown[]).includes(value);
}
