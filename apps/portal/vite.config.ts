import { defineConfig, mergeConfig } from "vite";
import { appConfig, loadAppEnv } from "@aomi-labs/app-kit/vite";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig(({ mode, command }) => {
  const env = loadAppEnv(root, mode);
  const cloudPreview =
    /^https:\/\/[a-z0-9-]+--8078--preview\.chatgpt\.site\/?$/.test(
      env.BETTER_AUTH_URL ?? "",
    );
  const base = appConfig({
    root,
    env,
    walletShims: true,
    nitro: {
      rolldownConfig: {
        preserveEntrySignatures: "allow-extension",
        output: {
          // Do not pull viem's shared helpers into a lazy wallet vendor's chunk.
          // Loading those helpers must not evaluate browser-only SDK modules.
          codeSplitting: { includeDependenciesRecursively: false },
          strictExecutionOrder: true,
        },
      },
    },
  });
  return mergeConfig(base, {
    // Avoid a separate gateway round trip for every source module.
    ...(cloudPreview && command === "serve"
      ? { experimental: { bundledDev: true } }
      : {}),
    resolve: {
      dedupe: ["@assistant-ui/react", "viem", "wagmi", "zustand"],
    },
    ssr: { noExternal: [/^@aomi-labs\//] },
  });
});
