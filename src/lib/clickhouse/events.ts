import { getClickHouseClient } from '@/lib/clickhouse/client'
import { chTimestamp } from '@/lib/clickhouse/time'
import type { StoredEvent } from '@/lib/ingest/stored'

function escapeId(id: string): string {
  return id.replace(/'/g, "''")
}

/** Skip actions already stored, so a retry after a crash does not count them twice. */
export async function insertStoredEvents(events: StoredEvent[]): Promise<number> {
  if (events.length === 0) return 0
  const ch = getClickHouseClient()
  const ids = events.map((e) => `'${escapeId(e.event_id)}'`).join(', ')
  const existingRs = await ch.query({
    query: `SELECT event_id FROM events WHERE event_id IN (${ids})`,
    format: 'JSONEachRow',
  })
  const existing = await existingRs.json<{ event_id: string }[]>()
  const have = new Set(existing.map((row) => row.event_id))
  const fresh = events.filter((e) => !have.has(e.event_id))
  if (fresh.length === 0) return 0

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10_000)
  try {
    await ch.insert({
      table: 'events',
      values: fresh.map((e) => ({
        event_id: e.event_id,
        event_name: e.event_name,
        timestamp: chTimestamp(new Date(e.timestamp)),
        user_id: e.user_id,
        anonymous_id: e.anonymous_id,
        session_id: e.session_id,
        source: e.source,
        properties: JSON.stringify(e.properties ?? {}),
        ingest_idempotency_key: e.ingest_idempotency_key,
      })),
      format: 'JSONEachRow',
      abort_signal: controller.signal,
    })
    return fresh.length
  } finally {
    clearTimeout(timeout)
  }
}

export async function insertAlias(anonymousId: string, userId: string, at = new Date()): Promise<void> {
  const ch = getClickHouseClient()
  await ch.insert({
    table: 'identity_aliases',
    values: [{
      anonymous_id: anonymousId,
      user_id: userId,
      updated_at: chTimestamp(at),
    }],
    format: 'JSONEachRow',
  })
}
