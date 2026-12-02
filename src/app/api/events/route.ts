import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { env } from '@/lib/env'
import { IngestEventSchema, IngestBatchSchema, type IngestEventInput } from '@/lib/contracts/event'
import { acceptIngest } from '@/lib/ingest/accept'

const SingleOrBatch = z.union([IngestEventSchema, IngestBatchSchema])

export async function POST(req: NextRequest) {
  const auth = req.headers.get('authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null
  if (!token || token !== env.INGEST_API_KEY) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let json: unknown
  try {
    json = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const parsed = SingleOrBatch.safeParse(json)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 })
  }

  const payload = parsed.data
  const rawEvents: IngestEventInput[] = 'events' in payload ? payload.events : [payload]
  const idempotencyKey = 'events' in payload ? payload.idempotencyKey : undefined

  const result = await acceptIngest(rawEvents, idempotencyKey)
  if (result.status === 'rejected') {
    return NextResponse.json({ error: 'Upstream insertion failed', detail: result.error }, { status: 502 })
  }
  if (result.status === 'in_progress') {
    return NextResponse.json({ status: 'in_progress', inserted: 0 }, { status: 409 })
  }
  return NextResponse.json({ status: result.status, inserted: result.inserted })
}
