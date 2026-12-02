import { prisma } from '@/lib/db/prisma'
import { getClickHouseClient } from '@/lib/clickhouse/client'
import { chTimestamp } from '@/lib/clickhouse/time'
import { env } from '@/lib/env'

const ACTOR_EXPR = "if(user_id IS NULL OR user_id = '', anonymous_id, user_id)"

let ready: Promise<void> | null = null

async function exec(query: string) {
  await getClickHouseClient().exec({ query })
}

async function countOf(query: string): Promise<number> {
  const rs = await getClickHouseClient().query({ query, format: 'JSONEachRow' })
  const rows = await rs.json<{ c: string | number }[]>()
  return Number(rows[0]?.c ?? 0)
}

async function createTables() {
  const db = env.CLICKHOUSE_DB
  await exec(`CREATE DATABASE IF NOT EXISTS ${db}`)

  await exec(`
    CREATE TABLE IF NOT EXISTS ${db}.events (
      event_id String,
      event_name LowCardinality(String),
      timestamp DateTime64(3, 'UTC'),
      user_id Nullable(String),
      anonymous_id Nullable(String),
      session_id Nullable(String),
      source LowCardinality(String),
      properties String,
      ingest_idempotency_key Nullable(String)
    )
    ENGINE = MergeTree
    PARTITION BY toYYYYMM(timestamp)
    ORDER BY (event_name, timestamp)
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS ${db}.identity_aliases (
      anonymous_id String,
      user_id String,
      updated_at DateTime64(3, 'UTC')
    )
    ENGINE = ReplacingMergeTree(updated_at)
    ORDER BY (anonymous_id)
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS ${db}.daily_actors (
      day Date,
      actor_id String,
      cnt UInt64
    )
    ENGINE = SummingMergeTree
    ORDER BY (day, actor_id)
  `)

  const dailyCount = await countOf(`SELECT count() AS c FROM ${db}.daily_actors`)
  const eventCount = await countOf(`SELECT count() AS c FROM ${db}.events`)
  if (dailyCount === 0 && eventCount > 0) {
    await exec(`
      INSERT INTO ${db}.daily_actors
      SELECT
        toDate(timestamp, 'UTC') AS day,
        ${ACTOR_EXPR} AS actor_id,
        toUInt64(count()) AS cnt
      FROM ${db}.events
      WHERE ${ACTOR_EXPR} != ''
      GROUP BY day, actor_id
    `)
  }

  await exec(`
    CREATE MATERIALIZED VIEW IF NOT EXISTS ${db}.daily_actors_mv
    TO ${db}.daily_actors
    AS
    SELECT
      toDate(timestamp, 'UTC') AS day,
      ${ACTOR_EXPR} AS actor_id,
      toUInt64(count()) AS cnt
    FROM ${db}.events
    WHERE ${ACTOR_EXPR} != ''
    GROUP BY day, actor_id
  `)

  const aliases = await prisma.identityAlias.findMany({
    select: { anonymousId: true, userId: true, createdAt: true },
  })
  if (aliases.length > 0) {
    await getClickHouseClient().insert({
      table: `${db}.identity_aliases`,
      values: aliases.map((row) => ({
        anonymous_id: row.anonymousId,
        user_id: row.userId,
        updated_at: chTimestamp(row.createdAt),
      })),
      format: 'JSONEachRow',
    })
  }
}

/** Create the analytics tables once per process, and backfill the daily counts if they are empty. */
export function ensureClickHouse(): Promise<void> {
  if (!ready) {
    ready = createTables().catch((err) => {
      ready = null
      throw err
    })
  }
  return ready
}
