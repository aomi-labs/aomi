# Agents and packages

A chat target is one canonical agent slug, such as `aomi/main`.

```bash
aomi chat "Find lending rates for USDC" --agent aomi/main
```

The main agent uses its own tools and enabled packages. Use `aomi library list --agent aomi/main` to see its enabled packages and
`aomi pipeline ops --agent aomi/main` to see its operations.
The account's Library lists packages and their enablement. An agent key resolves
one private agent; never put a key in the message body or URL.

Use the returned simulation and confirmation before approving a transaction.
A refusal is a boundary: changing targets does not bypass it. Build a package
with the companion `package-builder` skill when a new integration is needed.
