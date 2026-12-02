import { getClickHouseClient } from '@/lib/clickhouse/client'
import { ensureClickHouse } from '@/lib/clickhouse/ensure'
import { assertDay } from '@/lib/clickhouse/time'
import {
  ACTOR_SQL,
  DAILY_ACTOR_SQL,
  DAILY_IDENTITY_JOIN,
  EVENTS_IDENTITY_JOIN,
} from '@/lib/analytics/identity'

type Range = { from: Date; to: Date }

function fromUnix(date: Date): number {
  return date.getTime() / 1000
}

async function jsonRows<T>(query: string, query_params?: Record<string, unknown>): Promise<T> {
  await ensureClickHouse()
  const rs = await getClickHouseClient().query({ query, format: 'JSONEachRow', query_params })
  return rs.json<T>()
}

async function dailyReady(): Promise<boolean> {
  try {
    const rows = await jsonRows<{ c: string | number }[]>('SELECT count() AS c FROM daily_actors')
    return Number(rows[0]?.c ?? 0) > 0
  } catch {
    return false
  }
}

export async function getPeople(range: Range): Promise<number> {
  const useDaily = await dailyReady()
  if (useDaily) {
    const from = assertDay(range.from.toISOString().slice(0, 10))
    const to = assertDay(range.to.toISOString().slice(0, 10))
    const rows = await jsonRows<{ people: string | number }[]>(`
      SELECT uniqExact(${DAILY_ACTOR_SQL}) AS people
      FROM daily_actors AS d
      ${DAILY_IDENTITY_JOIN}
      WHERE d.day >= toDate('${from}') AND d.day < toDate('${to}')
    `)
    return Number(rows[0]?.people ?? 0)
  }
  const rows = await jsonRows<{ people: string | number }[]>(`
    SELECT uniqExact(${ACTOR_SQL}) AS people
    FROM events AS e
    ${EVENTS_IDENTITY_JOIN}
    WHERE e.timestamp >= toDateTime64(${fromUnix(range.from)}, 3, 'UTC')
      AND e.timestamp < toDateTime64(${fromUnix(range.to)}, 3, 'UTC')
  `)
  return Number(rows[0]?.people ?? 0)
}

export async function getStitchedVisitors(day: string): Promise<number> {
  const safe = assertDay(day)
  const useDaily = await dailyReady()
  if (useDaily) {
    const rows = await jsonRows<{ stitched: string | number }[]>(`
      SELECT uniqExact(d.actor_id) AS stitched
      FROM daily_actors AS d
      INNER JOIN (
        SELECT anonymous_id
        FROM identity_aliases
        GROUP BY anonymous_id
      ) AS id ON d.actor_id = id.anonymous_id
      WHERE d.day = toDate('${safe}')
    `)
    return Number(rows[0]?.stitched ?? 0)
  }
  const rows = await jsonRows<{ stitched: string | number }[]>(`
    SELECT uniqExact(e.anonymous_id) AS stitched
    FROM events AS e
    INNER JOIN (
      SELECT anonymous_id
      FROM identity_aliases
      GROUP BY anonymous_id
    ) AS linked ON e.anonymous_id = linked.anonymous_id
    WHERE toDate(e.timestamp, 'UTC') = toDate('${safe}')
  `)
  return Number(rows[0]?.stitched ?? 0)
}

export async function getTopEvents(params: Range & { limit?: number }) {
  const limit = params.limit ?? 20
  const rows = await jsonRows<{ event_name: string; cnt: string | number }[]>(`
    SELECT event_name, uniqExact(event_id) AS cnt
    FROM events
    WHERE timestamp >= toDateTime64(${fromUnix(params.from)}, 3, 'UTC')
      AND timestamp < toDateTime64(${fromUnix(params.to)}, 3, 'UTC')
    GROUP BY event_name
    ORDER BY cnt DESC
    LIMIT ${limit}
  `)
  return rows.map((r) => ({ event_name: r.event_name, cnt: Number(r.cnt) }))
}

export async function getDAU(params: Range) {
  const useDaily = await dailyReady()
  if (useDaily) {
    const from = assertDay(params.from.toISOString().slice(0, 10))
    const to = assertDay(params.to.toISOString().slice(0, 10))
    const rows = await jsonRows<{ day: string; dau: string | number }[]>(`
      SELECT toString(d.day) AS day, uniqExact(${DAILY_ACTOR_SQL}) AS dau
      FROM daily_actors AS d
      ${DAILY_IDENTITY_JOIN}
      WHERE d.day >= toDate('${from}') AND d.day < toDate('${to}')
      GROUP BY d.day
      ORDER BY d.day ASC
    `)
    return rows.map((r) => ({ day: r.day.slice(0, 10), dau: Number(r.dau) }))
  }
  const rows = await jsonRows<{ day: string; dau: string | number }[]>(`
    SELECT toString(toDate(e.timestamp, 'UTC')) AS day, uniqExact(${ACTOR_SQL}) AS dau
    FROM events AS e
    ${EVENTS_IDENTITY_JOIN}
    WHERE e.timestamp >= toDateTime64(${fromUnix(params.from)}, 3, 'UTC')
      AND e.timestamp < toDateTime64(${fromUnix(params.to)}, 3, 'UTC')
    GROUP BY day
    ORDER BY day ASC
  `)
  return rows.map((r) => ({ day: r.day.slice(0, 10), dau: Number(r.dau) }))
}

export async function getWAU(params: Range) {
  return getPeople(params)
}

export async function getEventStream(params: Range & {
  eventName?: string
  userId?: string
  anonymousId?: string
  limit?: number
  offset?: number
}) {
  const limit = params.limit ?? 50
  const offset = params.offset ?? 0
  const where = [
    `e.timestamp >= toDateTime64(${fromUnix(params.from)}, 3, 'UTC')`,
    `e.timestamp < toDateTime64(${fromUnix(params.to)}, 3, 'UTC')`,
  ]
  if (params.eventName) where.push('e.event_name = {event_name:String}')
  if (params.userId) where.push('e.user_id = {user_id:String}')
  if (params.anonymousId) where.push('e.anonymous_id = {anonymous_id:String}')

  return jsonRows<{
    timestamp: string
    event_name: string
    user_id: string | null
    anonymous_id: string | null
    session_id: string | null
    source: string
    properties: string
  }[]>(`
    SELECT e.timestamp, e.event_name, e.user_id, e.anonymous_id, e.session_id, e.source, e.properties
    FROM events AS e
    WHERE ${where.join(' AND ')}
    ORDER BY e.timestamp DESC
    LIMIT ${limit} OFFSET ${offset}
  `, {
    event_name: params.eventName,
    user_id: params.userId,
    anonymous_id: params.anonymousId,
  })
}

export type PersonEvent = {
  timestamp: string
  event_name: string
  user_id: string | null
  anonymous_id: string | null
  source: string
  properties: string
  actor: string
}

export async function getPersonEvents(personId: string, accountId?: string | null): Promise<PersonEvent[]> {
  const person = personId.trim()
  if (!person) return []
  const account = accountId && accountId !== person ? accountId : person
  return jsonRows<PersonEvent[]>(`
    SELECT e.timestamp, e.event_name, e.user_id, e.anonymous_id, e.source, e.properties,
           ${ACTOR_SQL} AS actor
    FROM events AS e
    ${EVENTS_IDENTITY_JOIN}
    WHERE e.user_id = {person:String}
       OR e.user_id = {account:String}
       OR e.anonymous_id = {person:String}
       OR id.user_id = {person:String}
       OR id.user_id = {account:String}
    ORDER BY e.timestamp DESC
    LIMIT 80
  `, { person, account })
}

export async function describePerson(personId: string): Promise<{ accountId: string | null; visitorIds: string[] }> {
  const person = personId.trim()
  if (!person) return { accountId: null, visitorIds: [] }
  const rows = await jsonRows<{ anonymous_id: string; user_id: string }[]>(`
    SELECT anonymous_id, user_id
    FROM (
      SELECT anonymous_id, argMax(user_id, updated_at) AS user_id
      FROM identity_aliases
      GROUP BY anonymous_id
    )
    WHERE anonymous_id = {person:String} OR user_id = {person:String}
  `, { person })
  if (rows.length === 0) return { accountId: null, visitorIds: [] }
  return {
    accountId: rows[0].user_id,
    visitorIds: rows.map((row) => row.anonymous_id),
  }
}

function funnelSelect(steps: string[], range: Range) {
  const esc = (s: string) => s.replace(/'/g, "''")
  const cols = steps
    .map(
      (name, i) =>
        `minIf(e.timestamp, e.event_name = '${esc(name)}') AS ts${i + 1}, ` +
        `maxIf(toUInt8(1), e.event_name = '${esc(name)}') AS has${i + 1}`,
    )
    .join(', ')
  const conditions: string[] = [`countIf(has1 = 1) AS step_1`]
  for (let i = 2; i <= steps.length; i++) {
    const has = Array.from({ length: i }, (_, k) => `has${k + 1} = 1`).join(' AND ')
    const ordered = Array.from({ length: i - 1 }, (_, k) => `ts${k + 1} <= ts${k + 2}`).join(' AND ')
    conditions.push(`countIf(${has} AND ${ordered}) AS step_${i}`)
  }
  const names = steps.map((s) => `'${esc(s)}'`).join(', ')
  return { cols, conditions, names, from: fromUnix(range.from), to: fromUnix(range.to) }
}

export async function getFunnelByDay(steps: string[], range: Range): Promise<{ day: string; counts: number[] }[]> {
  if (steps.length === 0) return []
  const { cols, conditions, names, from, to } = funnelSelect(steps, range)
  const hasCols = steps.map((_, i) => `has${i + 1}`).join(', ')
  const tsCols = steps.map((_, i) => `ts${i + 1}`).join(', ')
  const rows = await jsonRows<Record<string, string | number>[]>(`
    SELECT day, ${conditions.join(', ')}
    FROM (
      SELECT
        toString(toDate(ts1, 'UTC')) AS day,
        ${hasCols},
        ${tsCols}
      FROM (
        SELECT
          ${ACTOR_SQL} AS actor,
          ${cols}
        FROM events AS e
        ${EVENTS_IDENTITY_JOIN}
        WHERE e.timestamp >= toDateTime64(${from}, 3, 'UTC')
          AND e.timestamp < toDateTime64(${to}, 3, 'UTC')
          AND e.event_name IN (${names})
        GROUP BY actor
      )
      WHERE has1 = 1
    )
    GROUP BY day
    ORDER BY day
  `)
  return rows.map((row) => ({
    day: String(row.day).slice(0, 10),
    counts: steps.map((_, i) => Number(row[`step_${i + 1}`] ?? 0)),
  }))
}

export async function getFunnelStats(steps: string[], range: Range) {
  if (steps.length === 0) return []
  const { cols, conditions, names, from, to } = funnelSelect(steps, range)
  const rows = await jsonRows<Record<string, string | number>[]>(`
    WITH base AS (
      SELECT
        ${ACTOR_SQL} AS actor,
        ${cols}
      FROM events AS e
      ${EVENTS_IDENTITY_JOIN}
      WHERE e.timestamp >= toDateTime64(${from}, 3, 'UTC')
        AND e.timestamp < toDateTime64(${to}, 3, 'UTC')
        AND e.event_name IN (${names})
      GROUP BY actor
    )
    SELECT ${conditions.join(', ')} FROM base
  `)
  const row = rows[0]
  if (!row) return []
  const counts = steps.map((_, i) => Number(row[`step_${i + 1}`] ?? 0))
  return counts.map((count, i) => ({
    step: steps[i],
    count,
    conversion: counts[0] > 0 ? count / counts[0] : 0,
  }))
}
