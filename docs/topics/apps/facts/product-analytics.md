---
title: Product Analytics
owner: frontend
status: authoritative
area: apps
review_after_days: 30
sources_of_truth:
  - packages/app-kit/src/analytics.ts
  - packages/account/src/analytics.ts
  - packages/account/src/better-auth/analytics-plugin.ts
  - apps/edge/src/auth/oauth/grant-analytics.ts
  - apps/edge/src/kernel/posthog.ts
  - apps/edge/src/kernel/country.ts
---

# Product Analytics

PostHog holds product analytics: the acquisition and activation funnels for Chat and for MCP/CLI. Each environment has its own PostHog project; its project token is public and per environment (`NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` for Landing and Portal, the `POSTHOG_PROJECT_TOKEN` deploy var for Edge). Without a token nothing is sent. Google Analytics is gone.

## Browser (Landing and Portal)

- `@aomi-labs/app-kit/analytics` starts the pinned `posthog-js` SDK only after the visitor accepts cookies. The SDK is a separate chunk served from the app's own origin and loads no further PostHog scripts. Before consent nothing is requested, stored or sent. A decline acts at once and in every tab: `before_send` reads the stored choice for each event, events are sent one by one as they are captured, never batched, and the page's client is ended, which also drops the failed events it would retry. Another tab's decline ends it too, even when that tab has already accepted again. An ended client never restarts, so accepting again counts from the next page load, as a new visitor. Landing (aomi.dev) and Portal (aomi.chat) are separate sites, so each asks for consent itself.
- On staging.aomi.chat the consented QA visit (`utm_source=aomi-qa`, `utm_medium=qa`, campaign `aomi-qa-` plus 12 lowercase hex digits) enables WebDriver event capture. All other visits keep the SDK bot filter.
- Collection is pageviews with UTM attribution, never geolocated by PostHog and sent without an address (`$geoip_disable` and `$ip: null`, set on each event as it is sent so that a sign-out's reset cannot drop them): no autocapture, session recording, surveys, heatmaps or feature flags.
- Country is the one location field. Once the client may start (consent, a token, a page not excluded) the page asks its own Edge once, concurrently with loading the SDK (`GET /api/analytics/country`, same-origin, no referrer, 750 ms timeout), and starts PostHog after that bounded lookup. A known code rides on each event as the event property `country_code`; it is never stored, registered or set on the person. The outgoing event and its person properties drop inherited location properties, including SDK timezone fields, before adding this one validated country code. An empty, invalid, failed or late answer leaves it off and every event is still sent. A decline here or in another tab while Edge answers drops the answer and starts nothing.
- Every URL an event carries, the session entry URL included, keeps only its origin, path and campaign parameters (`utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `utm_id`, each cut to 200 characters). A campaign value that holds an email address, a URL or a wallet address is dropped. A referrer, entry or previous page that is itself never captured is reduced to `/`, and any page of another Aomi site (`aomi.chat`, `aomi.dev`, `aomi.build` and their subdomains) to its origin. PostHog keeps its state in the site's localStorage, never in a cookie, and the first URL it stores has fragments dropped and credential-bearing parameters (`code`, `state`, `token`, `return_to` and similar) masked.
- Declining clears every `ph_*` key PostHog stored, including from an earlier visit.
- Pages whose URL carries a capability or a code are never captured: Landing's Build review links (`/b/…`), and Portal's `/link/…`, `/oauth/…` and any `return_to` page.
- The campaign a page was opened with (its `utm_*` parameters) is held in memory, never stored, until consent. Once PostHog starts it registers it once as `first_utm_*` super properties, with `first_touch_at`, the time the page opened (a visitor may chat before accepting), so the first touch survives a consent given after an in-page navigation. A full-page redirect before consent (an OAuth round trip) loses it.
- Landing carries the campaign it was opened with onto its links to Portal (`forwardCampaign`): only the `utm_*` parameters travel, in the URL, and a link that names its own campaign keeps it.
- Landing's home page (`/`) is static HTML served by `apps/landing/src/server/home.ts`: it loads no analytics and forwards no campaign. A paid campaign that must be measured links straight to Portal (aomi.chat), not to aomi.dev's home page.
- Portal links the browser's anonymous visits to the signed-in canonical account (`identifyAccount`), also when the account loaded before PostHog did, and resets on sign-out. A guest is not identified (an identified guest person could no longer merge into its account through Edge's `$create_alias`): its canonical account id (the backend principal its task events carry, not its Better Auth user id) is registered as the `guest_id` property and sent once as `guest_linked`, which joins the browser's campaign to the guest's server-side task events. A visitor becomes a guest on its first message, after the account read, so Portal reads the account once more when that first turn ends (it starts before the guest exists); a guest restored on load is named from the account read. A guest's `/v1/account` read carries `session.accountId` for this. That is the only place browser and account identities meet; Landing visits are not linked to accounts.
- Portal's cookie banner is part of the page's flow and covers no control. In the app frame it sits below the composer, beside the full-height sidebar (`portal-aomi-frame.tsx`); every other page shows it under the page (`__root.tsx`). Guest onboarding shows the same choice as one line in the copyright line’s place (`CookieLine`, passed as `notice`), so its picture keeps the whole window.
- The choice is kept in localStorage (`aomi-cookie-consent`). While it is accept, and only then, a first-party cookie `aomi-analytics-consent=accepted` (`__Host-` prefixed on HTTPS so no other subdomain can set it, SameSite=Lax, 180 days, renewed on load) carries it to Edge; declining removes it, and so does a decline or removal in another tab, which follows what storage holds by then.

## Server (Edge)

Server events follow the same choice. Edge sends one only for a request from a Portal page whose browser carries that cookie (`analyticsAccepted`): it arrived on a portal host, brings no `Authorization` and passes the CSRF origin check. Any client can write the cookie, so the cookie alone proves nothing. A declined or unanswered banner, the headless API host, and every bearer client (MCP, CLI, device, widget, API key) send nothing. The choice belongs to the browser, not to the account. For a cookie-authenticated agent API call Edge also sets `x-aomi-analytics-consent: accepted`, which clients cannot send themselves; Backend's task events follow it. Someone who scripts their own browser session, with its cookies and origin, cannot be told apart from that browser.

Edge answers `GET /api/analytics/country` on Portal and Landing hosts only (not Build, the agent MCP host or the API host), before tracing, the database or any proxy. Only a request that `analyticsAccepted` (with its own origin as the only trusted one) and that the browser marks `Sec-Fetch-Site: same-origin`, with no Origin or its own, gets `{ "country_code": "DE" }`; every other request, and one whose country is unknown, gets an empty 204. Other methods get 405. Each answer is `Cache-Control: no-store`. The code is `request.cf.country` of the request Cloudflare handed the Worker, uppercase and two letters; Cloudflare's `XX` (unknown) and `T1` (Tor) and anything else are dropped. No header (`CF-IPCountry` included) counts, and neither the address nor any other `cf` field (region, city, coordinates) is read.

There is no MCP or CLI event. Count those connections in the database (`ba_oauth_*`) and their runs in `payment_runs`.

A guest that accepted and signs in is joined to its account (`$create_alias`); one that did not is merged in the database only.

Edge owns authentication events. They are keyed by the canonical account id, carry allowlisted properties only (no email, wallet address, IP or free text), and are sent after the response.

| Event           | When                                                                           | Properties                       |
| --------------- | ------------------------------------------------------------------------------ | -------------------------------- |
| `signed_up`     | A sign-in whose request created the canonical account or its Better Auth login | `method`                         |
| `signed_in`     | Every new session of a signed-in (not guest) user                              | `method`                         |
| `$create_alias` | A guest account merged into the account it signed in to                        | `alias` (the guest's account id) |

`method` is one of `evm_wallet`, `solana_wallet`, `provider`, `social`, `other`.

Each event's PostHog `uuid` is derived from its deduplication key (the session, the Better Auth user, or the merged guest) and its timestamp is when the fact happened, so a replayed event is stored once. A refused or failed send never changes the response; it is logged to Workers Logs as `analytics_delivery_failed` with the status or error kind and the event names. Backend task and commit outcomes (`task_started`, `task_finished`, `commit_finished`) are product-mono's.

Portal records guest onboarding only with analytics consent. The fixed events
`onboarding_viewed`, `onboarding_suggestion`, `onboarding_refresh`,
`onboarding_advance`, `onboarding_unavailable`, `onboarding_offered`,
`onboarding_dismissed`, `onboarding_started`, `onboarding_exhausted` and
`onboarding_signed_in` carry no chat text or wallet data. Started means the
visitor opened the sign-in picker from the conversation. “Use Aomi in your
agent” records `onboarding_agent_opened`, `onboarding_agent_app`,
`onboarding_agent_route` and `onboarding_agent_action`. Each carries the app’s
id (`agent`) and `mcp` or `skill` (`route`), and never the question.
