import { defineConfig, mergeConfig } from "vite";
import { appConfig, loadAppEnv } from "@aomi-labs/app-kit/vite";
import { deployStage } from "@aomi-labs/app-kit/platform";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadAppEnv(root, mode);
  const stage = deployStage(env);
  const backend =
    stage === "production"
      ? "https://api.aomi.dev"
      : stage === "preview"
        ? "https://api-staging.aomi.dev"
        : "http://127.0.0.1:8080";
  const base = appConfig({
    root,
    env,
    publicEnv: {
      NEXT_PUBLIC_BACKEND_URL: env.BACKEND_URL || backend,
      NEXT_PUBLIC_CHAT_URL:
        stage === "production"
          ? "https://aomi.chat"
          : "https://staging.aomi.chat",
    },
    walletShims: true,
    host: "0.0.0.0",
  });
  return mergeConfig(base, {
    resolve: {
      dedupe: ["@assistant-ui/react", "viem", "wagmi", "zustand"],
    },
    ssr: { noExternal: [/^@aomi-labs\//] },
  });
});
