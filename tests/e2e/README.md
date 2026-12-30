# Browser tests

## Journeys (fake agent, real Portal auth)

```bash
pnpm run build:packages   # once
AOMI_TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/<disposable-db> \
AOMI_TEST_DATABASE_DISPOSABLE=1 \
pnpm run test:journeys --project=portal
```

Playwright starts the fake upstream (port 3462), builds and starts the Portal
(3463) and puts the edge Worker in front of it on the public origin (3460,
`edge-host.ts`: `apps/edge` under `wrangler dev --local`, routed on `/api/*`,
`/v1/*` and `/.well-known/*` exactly as Cloudflare routes a portal host), then
starts the Vite embed example (3461) and runs `journeys/` against them. Drop
`--project` to run the `portal`, `embed-vite` and `mobile` projects. Specs use
the page object in `pom/` and the widget's `testIds`; only `/v1/agent/*` goes
to the in-memory fake in `fake-backend/`, whose request log is attached to
every test. Catalog, account and public discovery reads go through the Worker
to the fake upstream, which accepts bearers from the development keys of both
the edge (`aomi-edge-dev-1`) and the portal BFF (`aomi-bff-dev-1`,
`edge-keys.ts`).

## Production runners (CI)

- `pnpm run test:browser:contracts`: real-auth contracts (sign-in, signing,
  account isolation) on a production Portal behind the edge Worker and the
  packed Vite consumer.
- `pnpm run test:browser:consumers`: the journeys and the ordinary-turn
  performance gate (`performance/`) on the production Portal and packed Vite
  and Next.js consumers, then `scripts/performance/capture-ui.ts`.

Both need `CONSUMER_BASE_SHA` and the two database variables above. Set
`AOMI_PERF_PROFILE=1` to attach a CPU profile to the performance gate.

## AI QA (advisory, real ChatRC)

`pnpm ai-qa` has Claude drive a real Chromium page through the journey titles
above (minus the ones that need fake-backend controls, an embedding page, a
payment or a transaction) plus one signed-in session flow, on a hosted test
Portal. It signs in with the injected test wallet and aborts any execution or
transaction request. Each run writes `output/ai-qa/<run>/report.md`,
`report.json`, screenshots and a transcript per flow. It never fails on what
Claude finds; only a broken harness exits non-zero.

```sh
AOMI_HOSTED_E2E_PORTAL_URL=https://rc.aomi.chat \
AOMI_HOSTED_E2E_EVM_PRIVATE_KEY=0x<disposable unfunded key> \
ANTHROPIC_API_KEY=... pnpm ai-qa --flows sidebar   # --list shows the flows
```

`AOMI_AI_QA_MAX_STEPS` (30 turns per flow) and `AOMI_AI_QA_MAX_INPUT_TOKENS`
(6M for the run) bound the spend. product-mono's `ChatRC AI QA` workflow runs
it with the rc environment's key.

## Onboarding recordings

The `onboarding.spec.ts` journeys use the Portal and mobile projects with
controlled opening suggestions and agent replies. They use real Portal guest
sessions and a disposable wallet for SIWE. In the disposable database
environment above, run from the frontend checkout:

```bash
aomi-dev exec --repo frontend -- pnpm exec playwright test -c tests/e2e/onboarding/local.config.ts
```

When `JOURNEY_PORTAL_URL` points to an existing build, set `ONBOARDING_FRONTEND_SHA` to its revision. Otherwise the recording reports an unknown revision.

Set `ONBOARDING_CAPTURE=1` for reading pauses between interactions during local capture.

For hosted evidence, set `AOMI_HOSTED_E2E_PORTAL_URL` to the staging or RC
Portal origin and `ONBOARDING_FRONTEND_SHA` and `ONBOARDING_BACKEND_SHA` to the
deployed revisions. The public portfolio story uses `ONBOARDING_PUBLIC_ADDRESS`
(a public Ethereum demo address with several assets). The mobile SIWE story
uses `AOMI_HOSTED_E2E_EVM_PRIVATE_KEY` (an empty, disposable test wallet). Each
of those stories skips if its input is missing. Hosted runs consume inference.

```bash
aomi-dev exec --repo frontend -- pnpm exec playwright test -c tests/e2e/onboarding/live.config.ts
```

Set `ONBOARDING_EVAL_FILE` to the absolute path of
`aomi/bin/backend/fixtures/onboarding.json` in product-mono to record the
prompt evaluation set instead of the six walkthroughs. Each recording includes
a manual rubric in the index. Use Playwright's `--repeat-each` to sample
variation. Browser checks only assess interaction and transport.

`tests/e2e/onboarding/eval.ts` runs the 21 sector and fluency cells and the
variations in `aomi/bin/backend/fixtures/onboarding-journeys.json` as a guest
over HTTP. It answers the questions and writes every reply, with its tool
evidence, to `output/onboarding-eval/<time>/ledger.json`. Automated checks catch safety and interaction failures.
A reviewer checks whether the answer met the guest's goal, whether each figure
matches its source, asset, unit and time, and whether an invitation offered
a real account benefit. An answer can be complete without a trade, an amount
or a sign-in invitation. For trades, verify the guest's direction and exact
amount against the venue read, including network, fees and limits.
Use each case's `expectation` or `rubric` as a review guide. The guided
journeys `guided-usdc` and `guided-xrp` require a structured decision.
The runner never signs in or answers an approval.
A question the case has no words for ends the case, and the runner interrupts
that turn. It stops when a turn stays open or a guest limit is reached.

Pass individual IDs or groups in any combination. Omit selectors to run the
whole fixture. The `business` group includes both of these groups.

| Group | Case IDs |
| --- | --- |
| `primary` | `business-sol`, `business-xrp`, `business-usdc`, `business-spot` |
| `supplemental` | `business-holdings`, `business-nvdax`, `business-pepe` |

Business cases submit only the visitor's prompt and scripted clarifications.
For completed business cases, inspect the final `onboarding` object and
`questions[].onboarding` for the actual action, readings, units and sources.
The ledger keeps earlier replies and their corresponding blocks in order.
`timing` records client receipt of the first question, first structured
evidence and final decision in milliseconds from submission. It includes
polling latency. Mark the first **useful** insight separately during review.

Judge the guest experience and underlying capability separately. In
`assessment`, review the answer and next step against the guest's choices.
A verified limit with a useful explanation and a safe alternative can satisfy
the guest even if the venue is unavailable. Record that integration gap in
the business report. Neither a reported outcome nor a tool record proves
support. A structured primary action needs no trailing prompt. Check the
click separately in the browser. HTTP leaves clicks and semantic judgments
open. The dated XRP case checks a known contract. Score market discovery
separately.

```bash
ONBOARDING_PORTAL_URL=<origin> ONBOARDING_JOURNEYS_FILE=<absolute path> \
  aomi-dev exec --repo frontend -- pnpm exec tsx tests/e2e/onboarding/eval.ts business
```

Each run writes a dated directory under `output/playwright/onboarding-local`
or `output/playwright/onboarding-live`. Open `index.html` beside its WebM files
and `manifest.json`. Inspect the recordings before sharing. Raw local traces
stay in the test results and can include session credentials.
