// A visitor and the account they later create are one person.
// Events stay as they were captured. `identity_aliases` in ClickHouse records
// visitor -> account, and every count joins that table at read time.
// The join stays one statement no matter how many people have signed in.

export type AliasMap = Map<string, string>

/** Follow visitor -> account links to the final account. Cycles stop. */
export function resolveActor(rawId: string, aliases: AliasMap): string {
  const seen = new Set<string>()
  let id = rawId
  while (aliases.has(id) && !seen.has(id)) {
    seen.add(id)
    id = aliases.get(id)!
  }
  return id
}

/** Person id on an events row joined to `identity_aliases` as `id`. */
export const ACTOR_SQL = 'coalesce(nullIf(id.user_id, \'\'), e.user_id, e.anonymous_id)'

export const EVENTS_IDENTITY_JOIN = `
LEFT JOIN (
  SELECT anonymous_id, argMax(user_id, updated_at) AS user_id
  FROM identity_aliases
  GROUP BY anonymous_id
) AS id ON e.anonymous_id = id.anonymous_id
`

/** Person id on a daily_actors row joined the same way. */
export const DAILY_ACTOR_SQL = 'coalesce(nullIf(id.user_id, \'\'), d.actor_id)'

export const DAILY_IDENTITY_JOIN = `
LEFT JOIN (
  SELECT anonymous_id, argMax(user_id, updated_at) AS user_id
  FROM identity_aliases
  GROUP BY anonymous_id
) AS id ON d.actor_id = id.anonymous_id
`
