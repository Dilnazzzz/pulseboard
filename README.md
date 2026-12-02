# PulseBoard

![CI](https://github.com/Dilnazzzz/pulseboard/actions/workflows/ci.yml/badge.svg)

A morning briefing for a product. It says how many people used the app yesterday, where signup fell behind a normal day, whether a visitor who later made an account still counts as one person, and which reports never landed. Those sentences stay true when the app retries, when someone signs up, and as the history grows.

![Morning briefing](docs/briefing.png)

<table>
  <tr>
    <td><img src="docs/person.png" alt="One person, counted once" /></td>
    <td><img src="docs/funnels.png" alt="Where people stop" /></td>
  </tr>
</table>

## Architecture

```
Node/Web SDK ──▶ POST /api/events ──▶ ┌─ Postgres (Prisma): idempotency, event defs, funnels, reports
   (typed)        Zod validation      └─ ClickHouse: raw events (source of truth)
                  + idempotency                     │
                                                    ▼
                                         PulseBoard: yesterday · one person · where people stop · reports waiting
```

Events are written only to ClickHouse (the analytical source of truth) while Postgres holds transactional config — ingest requests (for idempotency), event definitions, identity aliases, funnel configs, and saved reports. The split is deliberate: ClickHouse serves fast columnar aggregation over billions of rows; Postgres serves the relational config the app mutates.

## API

The ingest surface is documented in [`openapi.yaml`](openapi.yaml) (also served at `/api/openapi`):

| Endpoint | Purpose |
|---|---|
| `POST /api/events` | ingest one event or a batch of ≤50. The same key is saved once. A failed save can be sent again; a save that already landed returns `duplicate` (bearer auth) |
| `POST /api/identify` | stitch an `anonymousId` to a `userId` (bearer auth) |
| `GET /api/health` | liveness + Postgres/ClickHouse readiness (200/503) for load balancers and uptime checks |
| `GET /api/metrics` | ingest-pipeline metrics: event counts, acceptance rate |

### Identity stitching

Events stay as they were captured. When a visitor logs in, `POST /api/identify` records `anonymous_id → user_id` in Postgres and in a ClickHouse table. Counts join that table at read time, so a guest and their account are one person in the briefing, the funnel, and the person lookup. The query stays the same size as more people sign up.

## Quickstart

```bash
cp .env.example .env
docker compose up -d          # Postgres + ClickHouse
npm install
npm run setup                 # prisma generate + migrate + ClickHouse DDL + seed funnels
npm run dev                   # http://localhost:3000
npm run demo:seed             # generate ~30 days of realistic demo events
```

Open PulseBoard and you'll see yesterday's people, where signup stalled, and any report that never landed.

## Tech

- Next.js 15 (App Router), TypeScript, Tailwind
- Prisma + Postgres
- ClickHouse (`@clickhouse/client`)
- Zod
- Vitest
- Docker Compose for local Postgres + ClickHouse

## Event Schema (ClickHouse)

Table `events` (MergeTree, partition by `toYYYYMM(timestamp)` order by `(event_name, timestamp)`):

- event_id String (UUID)
- event_name LowCardinality(String)
- timestamp DateTime64(3, 'UTC')
- user_id Nullable(String)
- anonymous_id Nullable(String)
- session_id Nullable(String)
- source LowCardinality(String)
- properties String (JSON string)
- ingest_idempotency_key Nullable(String)

## Metrics Definitions

- People: distinct people per day after joining visitor ids to accounts. The home screen's "last 7 days" is the seven full UTC days ending this morning.
- Repeats: a report whose key already landed is counted once. The briefing says how many times that happened in the last 7 days.

## Funnel Logic

For steps `[s1, s2, ...]` within a time range:

1. For each user (coalesced id), compute earliest timestamp per step
2. A user converts to step `i` if they have step `i` at time >= time of step `i-1`
3. Conversion per step is `count(step i) / count(step 1)`

Implemented as sequential CTEs in ClickHouse and unit-tested with a pure function.

## Manual setup

If you'd rather run the steps individually instead of `npm run setup`:

1. `cp .env.example .env`
2. `docker compose up -d` (Postgres + ClickHouse)
3. `npm install`
4. `npm run db:generate && npm run db:migrate`
5. `npm run ch:setup`
6. `npm run db:seed`
7. `npm run dev` (Next on http://localhost:3000)
8. Demo data: `npm run demo:seed`

## Required Scripts

- `dev` → `next dev`
- `db:migrate` → `prisma migrate dev`
- `db:generate` → `prisma generate`
- `db:seed` → `tsx prisma/seed.ts`
- `ch:setup` → run ClickHouse DDL
- `test` → `vitest`

## Screens

- Today: yesterday's people, repeats counted once, signup against a normal day, visitors who made an account, and reports that never landed (with Send again)
- One person: look up an account or a visitor id and see both as one person
- Actions: what people did most, each action counted once
- Funnels: ordered steps and conversion
- Reports: the list of reports still waiting, and Send again

## Tests

- Zod ingestion rules (IDs required, naming rules)
- Funnel correctness on synthetic dataset

Run: `npm test`

## Engineering notes

A few correctness details this project gets right, learned the hard way:

- **A failed save used to look like a success.** The idempotency key was stored before ClickHouse confirmed the write, so a retry was told `duplicate` and the events were gone. A key is `duplicate` only after the rows have landed. A rejected or interrupted save stays on the Reports page and can be sent again. Event ids are derived from the key, and a retry skips ids already stored.
- **People are counted from a daily table, joined to account links.** Yesterday and the last 7 days read `daily_actors` instead of scanning every raw event. A visitor id in that table resolves to their account at read time.
- **ClickHouse `count()` is UInt64 → JSON string.** Aggregates come back as strings over the HTTP interface; they're coerced to numbers at the query boundary so summing top-N doesn't string-concatenate.
- **`minIf(...)` over zero rows returns the epoch, not NULL.** A funnel step a user never fired would otherwise pass a `NOT NULL` check. Presence is tracked with explicit `maxIf(1, …)` flags, and step *i* requires the full ordered chain `ts1 ≤ … ≤ ts_i`.
- **Client config.** `@clickhouse/client` 0.2.x takes `host` (a full URL), not `url` — the wrong key silently falls back to `localhost:8123`.

CI (`.github/workflows/ci.yml`) runs typecheck, unit tests, and a production build against a Postgres service container on every push.

## Scaling Notes

- Materialized views for common aggregates
- Further partitioning by event_name, or TTL for old partitions
- Batching inserts on ingest
- Consider `JSON`/`Object('json')` for typed properties with constraints

## Acceptance Criteria (MVP)

- `docker compose up` starts Postgres + ClickHouse cleanly
- `POST /api/events` accepts events and writes to ClickHouse
- Duplicate `idempotencyKey` returns `duplicate` and does not double insert
- Today shows yesterday's people, signup against a normal day, and any report that never landed
- One person looks up an account or a visitor and shows their actions
- Funnels can be created and show conversion stats
- Seed/demo generator creates enough activity to make charts meaningful
- Tests pass (`npm test`)
