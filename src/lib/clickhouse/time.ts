export function chTimestamp(d: Date): string {
  return d.toISOString().replace('T', ' ').replace('Z', '')
}

export function utcDayString(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** Last full UTC day: [from, to). */
export function yesterdayWindow(now: Date): { from: Date; to: Date; day: string } {
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const from = new Date(to.getTime() - 86_400_000)
  return { from, to, day: utcDayString(from) }
}

/** ClickHouse sends `YYYY-MM-DD HH:MM:SS` with no zone. Treat that as UTC. */
export function utcTimestampLabel(timestamp: string): string {
  const normalized = timestamp.includes('T') ? timestamp : timestamp.replace(' ', 'T')
  const withZone = /(?:Z|[+-]\d\d:\d\d)$/.test(normalized) ? normalized : `${normalized}Z`
  return new Date(withZone).toISOString()
}

export function assertDay(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`Not a day: ${day}`)
  return day
}
