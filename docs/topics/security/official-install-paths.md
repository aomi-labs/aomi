---
title: Official Aomi install paths
description: Install Aomi packages and skills from their official sources.
---

# Official Aomi install paths

Use the exact package names and repository links below when you install Aomi.
A similar name does not establish that a package is published by Aomi Labs.

## Packages

- Widget: `npm install @aomi-labs/widget react react-dom`
- Headless library: `npm install @aomi-labs/react`
- TypeScript client: `npm install @aomi-labs/client`
- CLI: `npm install -g @aomi-labs/cli`

See the [source repository](https://github.com/aomi-labs/aomi) for package documentation.

## Skills

Install skills from the [Aomi skills repository](https://github.com/aomi-labs/skills):

```sh
npx skills add aomi-labs/skills
```

`aomi-labs/skills` identifies the GitHub repository, not an npm package.

## Hosted MCP

Register the hosted server once and verify discovery with `aomi_search`.

```sh
codex mcp add aomi --url https://mcp.aomi.dev/
```

Account tools request authorization in the browser. Existing installations retain their original credentials and resource-specific grants.

Clients that import JSON configuration can use the [hosted MCP config](https://aomi.dev/mcp.json).
