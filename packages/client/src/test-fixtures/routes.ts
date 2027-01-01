export type AomiHttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Every `x-aomi-auth` class the backend and manager document. */
export const AOMI_AUTH_CLASSES = [
  "public",
  "thread",
  "account",
  "optional_account",
  "agent_gate",
  "delegated",
  "service",
  "admin",
  "builder",
  "builder:read",
  "publisher:observe",
  "package:publish",
  "package:promote",
  "package:secrets",
  "agent:publish",
  "agent:promote",
] as const;

export type AomiAuthClass = (typeof AOMI_AUTH_CLASSES)[number];
