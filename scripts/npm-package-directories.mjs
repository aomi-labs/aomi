// Publication order: the CLI's optional binaries go before the CLI, so its
// install can resolve them.
export const NPM_PACKAGE_DIRECTORIES = [
  "packages/client",
  "packages/react",
  "packages/service-identity",
  "packages/account",
  "packages/deploy",
  "packages/build-core-linux-x64",
  "packages/build-core-darwin-arm64",
  "packages/cli",
  "packages/widget",
];
