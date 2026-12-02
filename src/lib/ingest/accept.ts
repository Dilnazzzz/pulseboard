import { Prisma } from '@prisma/client'
import { randomUUID } from 'crypto'
import { prisma } from '@/lib/db/prisma'
import { ensureClickHouse } from '@/lib/clickhouse/ensure'
import { insertStoredEvents } from '@/lib/clickhouse/events'
import { normalizeEvent, type IngestEventInput } from '@/lib/contracts/event'
import { decideIngest } from '@/lib/ingest/decide'
import { parseStored, toStored, type StoredEvent } from '@/lib/ingest/stored'

export type AcceptResult =
  | { status: 'accepted'; inserted: number }
  | { status: 'duplicate'; inserted: 0 }
  | { status: 'in_progress'; inserted: 0 }
  | { status: 'rejected'; inserted: 0; error: string }

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
}

function errorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : 'The report could not be saved'
  return message.slice(0, 500)
}

async function writeReceipt(ingestId: string, outcome: 'accepted' | 'duplicate' | 'rejected' | 'resent') {
  await prisma.ingestReceipt.create({ data: { ingestId, outcome } })
}

async function saveEvents(events: StoredEvent[]): Promise<void> {
  await insertStoredEvents(events)
}

export async function acceptIngest(rawEvents: IngestEventInput[], idempotencyKey?: string): Promise<AcceptResult> {
  await ensureClickHouse()
  const stored = rawEvents.map((event, index) => toStored(normalizeEvent(event, idempotencyKey, index)))
  const first = stored[0]

  if (!idempotencyKey) {
    try {
      await saveEvents(stored)
    } catch (err) {
      const reason = errorMessage(err)
      const row = await prisma.ingestRequest.create({
        data: {
          status: 'REJECTED',
          reason,
          payload: stored as unknown as Prisma.InputJsonValue,
          eventCount: stored.length,
          eventName: first.event_name,
          userId: first.user_id,
          anonymousId: first.anonymous_id,
          timestamp: new Date(first.timestamp),
        },
      })
      await writeReceipt(row.id, 'rejected')
      return { status: 'rejected', inserted: 0, error: reason }
    }
    const row = await prisma.ingestRequest.create({
      data: {
        status: 'ACCEPTED',
        payload: stored as unknown as Prisma.InputJsonValue,
        eventCount: stored.length,
        eventName: first.event_name,
        userId: first.user_id,
        anonymousId: first.anonymous_id,
        timestamp: new Date(first.timestamp),
      },
    })
    await writeReceipt(row.id, 'accepted')
    return { status: 'accepted', inserted: stored.length }
  }

  const claim = randomUUID()
  const now = new Date()
  let rowId: string
  let events = stored

  try {
    const row = await prisma.ingestRequest.create({
      data: {
        idempotencyKey,
        status: 'PENDING',
        claimToken: claim,
        claimedAt: now,
        payload: stored as unknown as Prisma.InputJsonValue,
        eventCount: stored.length,
        eventName: first.event_name,
        userId: first.user_id,
        anonymousId: first.anonymous_id,
        timestamp: new Date(first.timestamp),
      },
    })
    rowId = row.id
  } catch (err) {
    if (!isUniqueViolation(err)) throw err
    const existing = await prisma.ingestRequest.findUnique({ where: { idempotencyKey } })
    if (!existing) throw err
    const action = decideIngest({ status: existing.status, claimedAt: existing.claimedAt }, now)
    if (action === 'duplicate') {
      await writeReceipt(existing.id, 'duplicate')
      return { status: 'duplicate', inserted: 0 }
    }
    if (action === 'in_progress') {
      return { status: 'in_progress', inserted: 0 }
    }
    const claimed = await prisma.ingestRequest.updateMany({
      where: {
        id: existing.id,
        claimToken: existing.claimToken,
        status: { in: ['PENDING', 'REJECTED'] },
      },
      data: {
        status: 'PENDING',
        claimToken: claim,
        claimedAt: now,
        reason: null,
        ...(existing.payload == null
          ? { payload: stored as unknown as Prisma.InputJsonValue, eventCount: stored.length }
          : {}),
      },
    })
    if (claimed.count === 0) return { status: 'in_progress', inserted: 0 }
    rowId = existing.id
    events = parseStored(existing.payload) ?? stored
  }

  try {
    await saveEvents(events)
  } catch (err) {
    const reason = errorMessage(err)
    await prisma.ingestRequest.updateMany({
      where: { id: rowId, claimToken: claim },
      data: { status: 'REJECTED', reason },
    })
    await writeReceipt(rowId, 'rejected')
    return { status: 'rejected', inserted: 0, error: reason }
  }

  await prisma.ingestRequest.updateMany({
    where: { id: rowId, claimToken: claim },
    data: { status: 'ACCEPTED', reason: null },
  })
  await writeReceipt(rowId, 'accepted')
  return { status: 'accepted', inserted: events.length }
}
