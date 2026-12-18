import { defineConfig } from "vitest/config";

// Explicit opt-in lane: a client release reaches npm latest only once the
// selected backend serves every route the client calls.
export default defineConfig({
  test: {
    environment: "node",
    include: ["packages/client/src/production-routes.live.ts"],
  },
});
