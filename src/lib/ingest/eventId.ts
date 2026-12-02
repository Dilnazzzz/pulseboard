import { createHash, randomUUID } from 'crypto'

/** Same report and position always produce the same id, so a retry is the same action. */
export function deterministicEventId(idempotencyKey: string, index: number): string {
  const hex = createHash('sha256').update(`${idempotencyKey}:${index}`).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export function newEventId(idempotencyKey: string | undefined, index: number): string {
  if (!idempotencyKey) return randomUUID()
  return deterministicEventId(idempotencyKey, index)
}
