# Decisions

One line per durable decision: `date · @author · decision · link`. Append only; never edit or delete a line. A reversal is a new line that links the one it replaces.

- 2026-11-11 · @CeciliaZ030 · Repo markdown holds facts only; state lives in `STATE.md`, PRs and issues; no plan, log or report files · #872
- 2026-12-04 · @CeciliaZ030 · Rate-limit Aomi runs at the Edge with Workers Rate Limiting bindings, per Cloudflare location and approximate (anonymous and guests by IP or IPv6 /64, signed-in by account on MCP or bearer digest on the mirror); api-server's per-process limiter stays as a per-box guard; no sender or compute keys · #972
- 2026-12-09 · @CeciliaZ030 · MCP agents sign in once per machine: MCP refresh tokens slide 90 days on use behind the 5-minute access token; signing out of a live session revokes the MCP grants it gave, Settings → Connections revokes one client; no per-agent credential or DPoP grant, the Better Auth session stays the identity root · #1014
