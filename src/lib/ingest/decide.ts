export const CLAIM_WINDOW_MS = 60_000

export type IngestRowState = {
  status: string
  claimedAt: Date | null
}

export type IngestAction = 'insert' | 'duplicate' | 'retry' | 'in_progress'

/**
 * What to do with a report the app is sending.
 * A report we already saved is a duplicate.
 * A report that failed, or one whose save was interrupted, can be sent again.
 * A save that is still in flight stays in progress so two workers do not both write it.
 */
export function decideIngest(
  existing: IngestRowState | null,
  now: Date,
  windowMs = CLAIM_WINDOW_MS,
): IngestAction {
  if (!existing) return 'insert'
  if (existing.status === 'ACCEPTED') return 'duplicate'
  if (existing.status === 'REJECTED') return 'retry'
  if (existing.status === 'PENDING') {
    if (!existing.claimedAt) return 'retry'
    const age = now.getTime() - existing.claimedAt.getTime()
    if (age >= windowMs) return 'retry'
    return 'in_progress'
  }
  return 'retry'
}

/** Reports that have not landed: rejected, or a save that was interrupted. */
export function waitingWhere(now = new Date()) {
  const staleBefore = new Date(now.getTime() - CLAIM_WINDOW_MS)
  return {
    OR: [
      { status: 'REJECTED' },
      { status: 'PENDING', claimedAt: null },
      { status: 'PENDING', claimedAt: { lt: staleBefore } },
    ],
  }
}
