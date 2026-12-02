import { describe, it, expect } from 'vitest'
import { utcTimestampLabel } from '../time'

describe('utcTimestampLabel', () => {
  it('reads a ClickHouse timestamp as UTC', () => {
    expect(utcTimestampLabel('2026-12-01 15:00:00.000')).toBe('2026-12-01T15:00:00.000Z')
  })
})
