export const dynamic = 'force-dynamic'

import { loadBriefing } from '@/lib/briefing/load'
import { resentSentence } from '@/lib/briefing/copy'
import { resendAll } from '@/app/reports/actions'

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v
}

export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const briefing = await loadBriefing()
  const sent = Number(first(sp.sent) || 0)
  const unsent = Number(first(sp.unsent) || 0)
  const justSent = resentSentence(sent, unsent)

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <p className="text-sm text-gray-500">{briefing.dayLabel}</p>
        <h2 className="mt-2 text-2xl font-semibold leading-snug">{briefing.peopleSentence}</h2>
        <p className="mt-3 text-lg text-gray-800">{briefing.duplicateSentence}</p>
      </div>

      <p className="text-lg leading-relaxed">{briefing.funnelSentence}</p>
      <p className="text-lg leading-relaxed">{briefing.identitySentence}</p>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded border p-4">
        <div>
          <p className="text-lg">{briefing.failedSentence}</p>
          {justSent ? <p className="mt-1 text-sm text-gray-600">{justSent}</p> : null}
        </div>
        {briefing.failedCount > 0 ? (
          <form action={resendAll}>
            <input type="hidden" name="next" value="/" />
            <button type="submit" className="rounded bg-black px-3 py-2 text-sm text-white">
              Send again
            </button>
          </form>
        ) : null}
      </div>

      <p className="text-sm text-gray-500">{briefing.weekSentence}</p>

      <nav className="flex flex-wrap gap-4 text-sm">
        <a className="underline" href="/explorer">Look up one person</a>
        <a className="underline" href="/reports">Reports that never landed</a>
        <a className="underline" href="/funnels">Where people stop</a>
      </nav>
    </div>
  )
}
