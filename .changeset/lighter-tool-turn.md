---
"@aomi-labs/widget": patch
---

A chat turn with tools does less work while it renders: the Aomi mark's outline and the clock formatter are built once, and a step's pills are measured in the next frame.
