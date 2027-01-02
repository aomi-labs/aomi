import { deployStage, hosted, type AppEnv } from "@aomi-labs/app-kit/platform";

/** Publish only the Builder destination, never the raw deployment setting. */
export function buildChannelsUrl(env: AppEnv) {
  const production = deployStage(env) === "production";
  const origin =
    env.AOMI_BUILD_URL?.trim() || (production ? "https://build.aomi.dev" : "");
  if (!URL.canParse(origin)) return;
  const url = new URL(origin);
  if (url.username || url.password) return;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const staging =
    hosted(env) &&
    deployStage(env) !== "preview" &&
    ["https://build-staging.aomi.dev", "https://staging.aomi.build"].includes(
      url.origin,
    );
  if (
    local
      ? !["http:", "https:"].includes(url.protocol)
      : !(staging || (production && url.protocol === "https:"))
  )
    return;
  return new URL("/channels", url.origin).href;
}
