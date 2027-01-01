---
"@aomi-labs/client": patch
"@aomi-labs/account": patch
"@aomi-labs/widget": patch
---

A watching workflow's expired request says whether its condition still holds and offers "Get a new price". The replacement shows the old and new reading and trade. `aomi.workflows.schedules` gains `renew` and `dismiss`, runs carry `request`, and schedules carry `last_reading_at` and `unreadable_since`.
