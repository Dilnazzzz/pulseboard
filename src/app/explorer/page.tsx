import { describePerson, getPersonEvents } from '@/lib/analytics/queries'
import { personSentence } from '@/lib/briefing/copy'
import { utcTimestampLabel } from '@/lib/clickhouse/time'

export const dynamic = 'force-dynamic'

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v
}

export default async function PersonPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const person = (first(sp.person) || '').trim()
  const link = person ? await describePerson(person) : { accountId: null, visitorIds: [] as string[] }
  const events = person ? await getPersonEvents(person, link.accountId) : []

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-medium">Look up one person</h2>
      <p className="text-gray-700">
        Search an account or a visitor id. A visitor who later made an account shows up as one person.
      </p>

      <form action="/explorer" className="flex flex-wrap gap-2">
        <input
          name="person"
          defaultValue={person}
          placeholder="Account or visitor id"
          className="w-full max-w-md rounded border px-3 py-2"
        />
        <button type="submit" className="rounded bg-black px-3 py-2 text-sm text-white">Look up</button>
      </form>

      {person ? (
        <>
          <p className="text-lg">{personSentence(person, link.accountId, link.visitorIds)}</p>
          {events.length === 0 ? (
            <p className="text-sm text-gray-600">No actions for this person yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-600">
                  <th className="py-2">When</th>
                  <th className="py-2">Action</th>
                  <th className="py-2">Counted as</th>
                  <th className="py-2">Details</th>
                </tr>
              </thead>
              <tbody>
                {events.map((row, i) => (
                  <tr key={i} className="border-t align-top">
                    <td className="py-2 pr-4 whitespace-nowrap">{utcTimestampLabel(row.timestamp)}</td>
                    <td className="py-2 pr-4">{row.event_name.replace(/_/g, ' ')}</td>
                    <td className="py-2 pr-4">{row.actor}</td>
                    <td className="py-2 pr-4 text-xs">
                      <pre className="whitespace-pre-wrap break-all">{row.properties}</pre>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      ) : null}
    </div>
  )
}
