import { defineConfig } from "tsup";
import { entries } from "./package-entries.json";

export default defineConfig({
  entry: entries,
  outDir: "dist",
  format: ["esm"],
  target: "es2022",
  dts: false,
  splitting: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  minifySyntax: true,
  minifyWhitespace: true,
  banner: { js: '"use client";' },
  tsconfig: "tsconfig.json",
});
