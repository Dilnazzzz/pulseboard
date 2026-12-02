import 'dotenv/config'
import { env } from '@/lib/env'
import { prisma } from '@/lib/db/prisma'
import { normalizeEvent } from '@/lib/contracts/event'
import { toStored } from '@/lib/ingest/stored'

type Event = {
  eventName: string
  userId?: string
  anonymousId?: string
  sessionId?: string
  source?: 'web' | 'server' | 'mobile'
  properties?: Record<string, unknown>
  timestamp?: string
}

function randInt(n: number) { return Math.floor(Math.random() * n) }
function choice<T>(arr: T[]) { return arr[randInt(arr.length)] }
function chance(p: number) { return Math.random() < p }

const SOURCES: Array<'web' | 'server' | 'mobile'> = ['web', 'web', 'web', 'mobile', 'server']

async function main() {
  const now = new Date()
  const days = 30

  // Each user is assigned a fixed archetype up front, so the acquisition funnel
  // shows real cohort drop-off (some users abandon signup forever, some sign up
  // but never activate) rather than everyone eventually completing every step.
  const users = Array.from({ length: 60 }, (_, i) => {
    const completesSignup = chance(0.78) // 22% abandon signup permanently
    return {
      id: `user_${i + 1}`,
      source: choice(SOURCES),
      completesSignup,
      createsProject: completesSignup && chance(0.66),
      activates: chance(0.85), // ever opens the app
      clicks: chance(0.62), // ever clicks something once opened
      signupDay: days - randInt(days), // the day this user first signed up
    }
  })
  const at = (day: Date, ms: number) => new Date(day.getTime() + ms).toISOString()

  const all: Event[] = []
  const linked: { anonymousId: string; userId: string }[] = []
  // A few people started as visitors yesterday, then made an account.
  // The briefing should count each of them once.
  const yesterdayNoon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1, 15, 0, 0))
  for (let i = 0; i < 8; i++) {
    const anonymousId = `anon_visit_${i + 1}`
    const userId = `user_linked_${i + 1}`
    const started = new Date(yesterdayNoon.getTime() + i * 60_000).toISOString()
    all.push({ eventName: 'signup_started', anonymousId, source: 'web', timestamp: started })
    if (i < 5) {
      linked.push({ anonymousId, userId })
      all.push({
        eventName: 'signup_completed',
        userId,
        source: 'web',
        timestamp: new Date(yesterdayNoon.getTime() + i * 60_000 + 30_000).toISOString(),
      })
    }
  }

  for (const u of users) {
    const signupDate = new Date(now.getTime() - u.signupDay * 86400_000)
    const session = crypto.randomUUID()

    // Acquisition funnel plays out in the user's first session.
    all.push({ eventName: 'signup_started', userId: u.id, sessionId: session, source: u.source, properties: { plan: choice(['free', 'free', 'pro']) }, timestamp: at(signupDate, randInt(30 * 60 * 1000)) })
    if (u.completesSignup) {
      all.push({ eventName: 'signup_completed', userId: u.id, sessionId: session, source: u.source, timestamp: at(signupDate, 30 * 60 * 1000 + randInt(60 * 60 * 1000)) })
      if (u.createsProject) {
        all.push({ eventName: 'first_project_created', userId: u.id, sessionId: session, source: u.source, properties: { template: choice(['kanban', 'blank', 'roadmap']) }, timestamp: at(signupDate, 90 * 60 * 1000 + randInt(90 * 60 * 1000)) })
      }
    }

    // Returning activity: only completed users come back on later days.
    if (!u.completesSignup) continue
    for (let d = u.signupDay - 1; d >= 0; d--) {
      const day = new Date(now.getTime() - d * 86400_000)
      const weekday = day.getUTCDay()
      const returnP = weekday === 0 || weekday === 6 ? 0.3 : 0.55 // weekends quieter
      if (!chance(returnP)) continue
      const s = crypto.randomUUID()
      if (u.activates) {
        all.push({ eventName: 'app_opened', userId: u.id, sessionId: s, source: u.source, timestamp: at(day, randInt(30 * 60 * 1000)) })
        if (u.clicks) {
          const n = 1 + randInt(4)
          for (let i = 0; i < n; i++) {
            all.push({ eventName: 'button_clicked', userId: u.id, sessionId: s, source: u.source, properties: { id: choice(['save', 'share', 'delete', 'invite']) }, timestamp: at(day, 30 * 60 * 1000 + randInt(2 * 60 * 60 * 1000)) })
          }
        }
      }
    }
  }

  // Send in batches. A per-run id keeps idempotency keys unique across reseeds
  // (re-running with the same keys would be deduped and insert nothing).
  const runId = Date.now().toString(36)
  console.log(`Sending ${all.length} events ...`)
  const batchSize = 50
  const sent: { batch: Event[]; idempotencyKey: string }[] = []
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${env.INGEST_API_KEY}`,
  }
  for (let i = 0; i < all.length; i += batchSize) {
    const batch = all.slice(i, i + batchSize)
    const idempotencyKey = `demo_${runId}_${i}`
    const res = await fetch(env.NEXT_PUBLIC_PULSEBOARD_INGEST_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ events: batch, idempotencyKey }),
    })
    if (!res.ok) {
      console.error('Batch failed', i, await res.text())
      break
    }
    sent.push({ batch, idempotencyKey })
  }

  // Send two reports again. The briefing should say they were counted once.
  for (const again of sent.slice(0, 2)) {
    const res = await fetch(env.NEXT_PUBLIC_PULSEBOARD_INGEST_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ events: again.batch, idempotencyKey: again.idempotencyKey }),
    })
    if (!res.ok) console.error('Replay failed', await res.text())
  }

  const identifyUrl = new URL('/api/identify', env.NEXT_PUBLIC_PULSEBOARD_INGEST_URL)
  for (const link of linked) {
    const res = await fetch(identifyUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(link),
    })
    if (!res.ok) console.error('Identify failed', link.anonymousId, await res.text())
  }

  // One report that never landed, so the home screen has something to send again.
  const missed = toStored(normalizeEvent({
    eventName: 'signup_completed',
    userId: 'user_recovered',
    source: 'mobile',
    timestamp: yesterdayNoon.toISOString(),
    properties: { plan: 'free' },
  }, `demo_${runId}_unsent`, 0))
  await prisma.ingestRequest.create({
    data: {
      idempotencyKey: `demo_${runId}_unsent`,
      status: 'REJECTED',
      reason: 'The app timed out before the report could be saved',
      eventName: missed.event_name,
      userId: missed.user_id,
      timestamp: new Date(missed.timestamp),
      eventCount: 1,
      payload: [missed],
    },
  })

  console.log('Demo generation complete')
  console.log('Open the home page. One report is waiting, and Send again will land it.')
  await prisma.$disconnect()
}

main().catch(async (e) => {
  console.error(e)
  await prisma.$disconnect()
  process.exit(1)
})

