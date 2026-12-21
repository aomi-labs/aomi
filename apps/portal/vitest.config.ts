import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import workspace from "../../vitest.config";

export default defineConfig({
  ...workspace,
  test: {
    ...workspace.test,
    setupFiles: [fileURLToPath(new URL("../../vitest.setup.ts", import.meta.url))],
    server: { deps: { inline: ["server-only", "client-only"] } },
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
});
