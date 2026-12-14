---
"@aomi-labs/cli": major
"@aomi-labs/build-core-darwin-arm64": major
"@aomi-labs/build-core-linux-x64": major
---

Build and publish 2.0 packages and agents from `aomi.yaml`. To convert a
1.x project, run `aomi build migrate <dir> --out <new-dir>`. Use
`aomi build contracts add` for ABIs and IDLs. The 2.0 builder reads token
references from YAML and removes the old `--tokens` option.
