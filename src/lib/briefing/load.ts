import { prisma } from '@/lib/db/prisma'
import { getFunnelByDay, getPeople, getStitchedVisitors } from '@/lib/analytics/queries'
import { yesterdayWindow } from '@/lib/clickhouse/time'
import {
  duplicateSentence,
  failedSentence,
  funnelSentence,
  identitySentence,
  peopleSentence,
  summarizeFunnel,
  weekSentence,
} from '@/lib/briefing/copy'
import { waitingWhere } from '@/lib/ingest/decide'

export type Briefing = {
  dayLabel: string
  peopleSentence: string
  duplicateSentence: string
  funnelSentence: string
  identitySentence: string
  failedSentence: string
  weekSentence: string
  failedCount: number
  people: number
}

function dayLabel(from: Date): string {
  const formatted = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(from)
  return `Yesterday, ${formatted} (UTC)`
}

export async function loadBriefing(now = new Date()): Promise<Briefing> {
  const yesterday = yesterdayWindow(now)
  const historyFrom = new Date(yesterday.from.getTime() - 28 * 86_400_000)
  const weekFrom = new Date(yesterday.to.getTime() - 7 * 86_400_000)
  const duplicatesSince = new Date(now.getTime() - 7 * 86_400_000)

  const funnel = await prisma.funnel.findFirst({
    where: { name: { contains: 'signup', mode: 'insensitive' } },
    orderBy: { createdAt: 'asc' },
  }) ?? await prisma.funnel.findFirst({ orderBy: { createdAt: 'asc' } })

  const steps = Array.isArray(funnel?.stepsJson) ? funnel.stepsJson.filter((step): step is string => typeof step === 'string') : []

  const [people, weekPeople, stitched, duplicateReports, failedCount, byDay] = await Promise.all([
    getPeople(yesterday),
    getPeople({ from: weekFrom, to: yesterday.to }),
    getStitchedVisitors(yesterday.day),
    prisma.ingestReceipt.count({
      where: { outcome: 'duplicate', createdAt: { gte: duplicatesSince } },
    }),
    prisma.ingestRequest.count({ where: waitingWhere(now) }),
    steps.length > 0 ? getFunnelByDay(steps, { from: historyFrom, to: yesterday.to }) : Promise.resolve([]),
  ])

  const summary = steps.length > 0
    ? summarizeFunnel(steps, byDay, yesterday.day)
    : null

  return {
    dayLabel: dayLabel(yesterday.from),
    people: people,
    peopleSentence: peopleSentence(people),
    duplicateSentence: duplicateSentence(duplicateReports),
    funnelSentence: summary
      ? funnelSentence({ funnelName: funnel?.name ?? 'signup', ...summary })
      : 'Signup steps are not set up yet.',
    identitySentence: identitySentence(stitched),
    failedSentence: failedSentence(failedCount),
    weekSentence: weekSentence(weekPeople),
    failedCount,
  }
}
