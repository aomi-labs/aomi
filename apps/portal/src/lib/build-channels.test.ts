import { expect, it } from "vitest";
import { buildChannelsUrl } from "./build-channels";

it("links only to channels in the configured Build environment", () => {
  expect(buildChannelsUrl({ VERCEL_ENV: "production" })).toBe(
    "https://build.aomi.dev/channels",
  );
  expect(
    buildChannelsUrl({
      AOMI_DEPLOY_STAGE: "staging",
      AOMI_BUILD_URL: "https://build-staging.aomi.dev/",
    }),
  ).toBe("https://build-staging.aomi.dev/channels");
  expect(buildChannelsUrl({ AOMI_BUILD_URL: "http://localhost:3001" })).toBe(
    "http://localhost:3001/channels",
  );
});
it("never sends local or preview users to production", () => {
  for (const env of [
    {},
    { VERCEL_ENV: "preview" },
    { VERCEL_ENV: "preview", AOMI_BUILD_URL: "https://build-staging.aomi.dev" },
    { AOMI_BUILD_URL: "https://build.aomi.dev" },
    { VERCEL_ENV: "preview", AOMI_BUILD_URL: "https://build.aomi.dev" },
    { VERCEL_ENV: "production", AOMI_BUILD_URL: "javascript:void(0)" },
  ])
    expect(buildChannelsUrl(env)).toBeUndefined();
});
