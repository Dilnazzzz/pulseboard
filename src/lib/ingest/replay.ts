import { prisma } from '@/lib/db/prisma'
import { ensureClickHouse } from '@/lib/clickhouse/ensure'
import { insertStoredEvents } from '@/lib/clickhouse/events'
import { decideIngest } from '@/lib/ingest/decide'
import { parseStored } from '@/lib/ingest/stored'
import { randomUUID } from 'crypto'

const MISSING_PAYLOAD = 'The original actions were not saved, so this report cannot be sent again.'

export async function replayOne(id: string): Promise<'sent' | 'skipped' | 'failed'> {
  await ensureClickHouse()
  const existing = await prisma.ingestRequest.findUnique({ where: { id } })
  if (!existing) return 'skipped'

  const now = new Date()
  const action = decideIngest({ status: existing.status, claimedAt: existing.claimedAt }, now)
  if (action === 'duplicate' || action === 'in_progress' || action === 'insert') return 'skipped'

  const claim = randomUUID()
  const claimed = await prisma.ingestRequest.updateMany({
    where: {
      id: existing.id,
      claimToken: existing.claimToken,
      status: { in: ['PENDING', 'REJECTED'] },
    },
    data: { status: 'PENDING', claimToken: claim, claimedAt: now, reason: null },
  })
  if (claimed.count === 0) return 'skipped'

  const events = parseStored(existing.payload)
  if (!events || events.length === 0) {
    await prisma.ingestRequest.updateMany({
      where: { id: existing.id, claimToken: claim },
      data: { status: 'REJECTED', reason: MISSING_PAYLOAD },
    })
    return 'failed'
  }

  try {
    await insertStoredEvents(events)
  } catch (err) {
    const reason = err instanceof Error ? err.message.slice(0, 500) : 'The report could not be saved'
    await prisma.ingestRequest.updateMany({
      where: { id: existing.id, claimToken: claim },
      data: { status: 'REJECTED', reason },
    })
    return 'failed'
  }

  await prisma.ingestRequest.updateMany({
    where: { id: existing.id, claimToken: claim },
    data: { status: 'ACCEPTED', reason: null },
  })
  await prisma.ingestReceipt.create({ data: { ingestId: existing.id, outcome: 'resent' } })
  return 'sent'
}

export async function replayRejected(): Promise<{ sent: number; failed: number }> {
  const rows = await prisma.ingestRequest.findMany({
    where: { status: { in: ['REJECTED', 'PENDING'] } },
    orderBy: { receivedAt: 'asc' },
    take: 100,
  })
  let sent = 0
  let failed = 0
  const now = new Date()
  for (const row of rows) {
    const action = decideIngest({ status: row.status, claimedAt: row.claimedAt }, now)
    if (action !== 'retry') continue
    const result = await replayOne(row.id)
    if (result === 'sent') sent += 1
    else if (result === 'failed') failed += 1
  }
  return { sent, failed }
}
