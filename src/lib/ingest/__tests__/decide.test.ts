import { describe, it, expect } from 'vitest'
import { decideIngest } from '../decide'

const now = new Date('2026-12-01T12:00:00.000Z')

describe('decideIngest', () => {
  it('inserts a report it has never seen', () => {
    expect(decideIngest(null, now)).toBe('insert')
  })

  it('treats an already saved report as a duplicate', () => {
    expect(decideIngest({ status: 'ACCEPTED', claimedAt: now }, now)).toBe('duplicate')
  })

  it('lets a failed report be sent again', () => {
    expect(decideIngest({ status: 'REJECTED', claimedAt: now }, now)).toBe('retry')
  })

  it('waits while another save of the same report is in flight', () => {
    const claimedAt = new Date(now.getTime() - 5_000)
    expect(decideIngest({ status: 'PENDING', claimedAt }, now)).toBe('in_progress')
  })

  it('retries a save that was interrupted', () => {
    const claimedAt = new Date(now.getTime() - 120_000)
    expect(decideIngest({ status: 'PENDING', claimedAt }, now)).toBe('retry')
    expect(decideIngest({ status: 'PENDING', claimedAt: null }, now)).toBe('retry')
  })
})
