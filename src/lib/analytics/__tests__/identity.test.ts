import { describe, it, expect } from 'vitest'
import { resolveActor, ACTOR_SQL, EVENTS_IDENTITY_JOIN, type AliasMap } from '../identity'

describe('resolveActor', () => {
  it('returns the id unchanged when there is no alias', () => {
    expect(resolveActor('anon_1', new Map())).toBe('anon_1')
  })

  it('maps an anonymous id to its user', () => {
    const m: AliasMap = new Map([['anon_1', 'user_7']])
    expect(resolveActor('anon_1', m)).toBe('user_7')
  })

  it('follows a multi-hop chain to the endpoint', () => {
    const m: AliasMap = new Map([
      ['anon_1', 'anon_2'],
      ['anon_2', 'user_7'],
    ])
    expect(resolveActor('anon_1', m)).toBe('user_7')
  })

  it('does not loop forever on a cycle', () => {
    const m: AliasMap = new Map([
      ['a', 'b'],
      ['b', 'a'],
    ])
    expect(['a', 'b']).toContain(resolveActor('a', m))
  })
})

describe('identity join', () => {
  it('counts a visitor and their account as one person inside the query', () => {
    expect(ACTOR_SQL).toContain('e.user_id')
    expect(ACTOR_SQL).toContain('e.anonymous_id')
    expect(ACTOR_SQL).toContain('id.user_id')
    expect(EVENTS_IDENTITY_JOIN).toContain('identity_aliases')
    expect(EVENTS_IDENTITY_JOIN).not.toContain('transform(')
  })
})
