import { describe, it, expect } from 'vitest'
import { deterministicEventId } from '../eventId'

describe('deterministicEventId', () => {
  it('keeps the same id for the same report and position', () => {
    expect(deterministicEventId('batch-1', 0)).toBe(deterministicEventId('batch-1', 0))
  })

  it('gives each action in a report its own id', () => {
    expect(deterministicEventId('batch-1', 0)).not.toBe(deterministicEventId('batch-1', 1))
  })
})
