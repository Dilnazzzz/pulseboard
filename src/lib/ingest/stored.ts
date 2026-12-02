import { z } from 'zod'
import type { NormalizedEvent } from '@/lib/contracts/event'

export const StoredEventSchema = z.object({
  event_id: z.string().min(1),
  event_name: z.string().min(1),
  timestamp: z.string().min(1),
  user_id: z.string().nullable(),
  anonymous_id: z.string().nullable(),
  session_id: z.string().nullable(),
  source: z.string(),
  properties: z.record(z.any()).default({}),
  ingest_idempotency_key: z.string().nullable(),
})

export type StoredEvent = z.infer<typeof StoredEventSchema>

export function toStored(event: NormalizedEvent): StoredEvent {
  return {
    event_id: event.event_id,
    event_name: event.event_name,
    timestamp: event.timestamp.toISOString(),
    user_id: event.user_id,
    anonymous_id: event.anonymous_id,
    session_id: event.session_id,
    source: event.source,
    properties: event.properties ?? {},
    ingest_idempotency_key: event.ingest_idempotency_key,
  }
}

export function parseStored(payload: unknown): StoredEvent[] | null {
  const parsed = z.array(StoredEventSchema).safeParse(payload)
  return parsed.success ? parsed.data : null
}
