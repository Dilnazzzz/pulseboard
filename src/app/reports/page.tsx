export const dynamic = 'force-dynamic'

import { prisma } from '@/lib/db/prisma'
import { failedSentence, formatCount, resentSentence } from '@/lib/briefing/copy'
import { resendAll, resendOne } from '@/app/reports/actions'
import { waitingWhere } from '@/lib/ingest/decide'

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v
}

function when(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(date)
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const sent = Number(first(sp.sent) || 0)
  const unsent = Number(first(sp.unsent) || 0)
  const justSent = resentSentence(sent, unsent)
  const waiting = await prisma.ingestRequest.findMany({
    where: waitingWhere(),
    orderBy: { receivedAt: 'desc' },
    take: 50,
  })

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-medium">Reports that never landed</h2>
          <p className="mt-2 text-lg">{failedSentence(waiting.length)}</p>
          {justSent ? <p className="mt-1 text-sm text-gray-600">{justSent}</p> : null}
        </div>
        {waiting.length > 0 ? (
          <form action={resendAll}>
            <input type="hidden" name="next" value="/reports" />
            <button type="submit" className="rounded bg-black px-3 py-2 text-sm text-white">
              Send again
            </button>
          </form>
        ) : null}
      </div>

      {waiting.length > 0 ? (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-600">
              <th className="py-2">When</th>
              <th className="py-2">What</th>
              <th className="py-2">Actions</th>
              <th className="py-2">What went wrong</th>
              <th className="py-2"></th>
            </tr>
          </thead>
          <tbody>
            {waiting.map((row) => (
              <tr key={row.id} className="border-t align-top">
                <td className="py-2 pr-3 whitespace-nowrap">{when(row.receivedAt)} UTC</td>
                <td className="py-2 pr-3">{row.eventName.replace(/_/g, ' ')}</td>
                <td className="py-2 pr-3">{formatCount(row.eventCount)}</td>
                <td className="py-2 pr-3 text-gray-700">{row.reason ?? 'The report did not land.'}</td>
                <td className="py-2">
                  <form action={resendOne}>
                    <input type="hidden" name="id" value={row.id} />
                    <button type="submit" className="underline">Send this again</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-sm text-gray-600">Nothing is waiting.</p>
      )}
    </div>
  )
}
