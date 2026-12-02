const STEP_LABELS: Record<string, string> = {
  signup_started: 'starting signup',
  signup_completed: 'finishing signup',
  first_project_created: 'creating the first project',
  app_opened: 'opening the app',
  button_clicked: 'using the app',
}

export function formatCount(n: number): string {
  return new Intl.NumberFormat('en-US').format(n)
}

export function inTen(rate: number): number {
  return Math.max(0, Math.min(10, Math.round(rate * 10)))
}

export function stepLabel(step: string): string {
  return STEP_LABELS[step] ?? step.replace(/_/g, ' ')
}

export function peopleSentence(people: number): string {
  const noun = people === 1 ? 'person' : 'people'
  return `Yesterday ${formatCount(people)} ${noun} used the app.`
}

export function duplicateSentence(duplicateReports: number): string {
  if (duplicateReports === 0) {
    return 'Reports that arrive twice are counted once.'
  }
  if (duplicateReports === 1) {
    return 'In the last 7 days, 1 report was sent a second time. That action was counted once.'
  }
  return `In the last 7 days, ${formatCount(duplicateReports)} reports were sent a second time. Each of those actions was counted once.`
}

export function identitySentence(stitched: number): string {
  if (stitched === 0) {
    return 'When a visitor later makes an account, they stay one person in these numbers.'
  }
  if (stitched === 1) {
    return '1 visitor later made an account. They count as one person.'
  }
  return `${formatCount(stitched)} visitors later made an account. Each one counts as a single person.`
}

export function failedSentence(waiting: number): string {
  if (waiting === 0) return 'Every report the app sent has landed.'
  if (waiting === 1) return '1 report from the app never landed.'
  return `${formatCount(waiting)} reports from the app never landed.`
}

export function weekSentence(people: number): string {
  const noun = people === 1 ? 'person' : 'people'
  return `${formatCount(people)} ${noun} used the app in the last 7 days.`
}

export function resentSentence(sent: number, unsent: number): string | null {
  if (sent <= 0 && unsent <= 0) return null
  if (sent <= 0) {
    return unsent === 1 ? '1 report still has not landed.' : `${formatCount(unsent)} reports still have not landed.`
  }
  const sentPart = sent === 1 ? 'Sent 1 report that had not landed.' : `Sent ${formatCount(sent)} reports that had not landed.`
  if (unsent <= 0) return sentPart
  const still = unsent === 1 ? '1 still has not landed.' : `${formatCount(unsent)} still have not landed.`
  return `${sentPart} ${still}`
}

export function personSentence(searched: string, accountId: string | null, visitorIds: string[]): string {
  if (accountId && accountId !== searched) {
    return `This visitor and account ${accountId} are the same person. The actions below belong to both.`
  }
  if (accountId === searched && visitorIds.length === 1) {
    return 'This account includes 1 earlier visit from before they signed in. Those actions are part of this person.'
  }
  if (accountId === searched && visitorIds.length > 1) {
    return `This account includes ${formatCount(visitorIds.length)} earlier visits from before they signed in. Those actions are part of this person.`
  }
  return 'These are the actions for this person.'
}

function journey(funnelName: string): string {
  if (/signup/i.test(funnelName)) return 'signup'
  const trimmed = funnelName.replace(/\s*funnel\s*/i, '').trim()
  return trimmed || 'these steps'
}

export function biggestDrop(steps: { step: string; count: number }[]): string | null {
  let worst = 0
  let name: string | null = null
  for (let i = 1; i < steps.length; i++) {
    const drop = steps[i - 1].count - steps[i].count
    if (drop > worst) {
      worst = drop
      name = steps[i].step
    }
  }
  return name
}

export function summarizeFunnel(
  stepNames: string[],
  days: { day: string; counts: number[] }[],
  yesterday: string,
): {
  yesterdayRate: number | null
  normalRate: number | null
  stallStep: string | null
  started: number
} {
  const found = days.find((d) => d.day.slice(0, 10) === yesterday)
  const counts = stepNames.map((_, i) => found?.counts[i] ?? 0)
  const started = counts[0] ?? 0
  const finished = counts[counts.length - 1] ?? 0
  const yesterdayRate = started > 0 ? finished / started : null
  const prior = days.filter((d) => d.day.slice(0, 10) !== yesterday && (d.counts[0] ?? 0) > 0)
  const normalRate = prior.length
    ? prior.reduce((sum, d) => sum + (d.counts[d.counts.length - 1] ?? 0) / d.counts[0], 0) / prior.length
    : null
  const paired = stepNames.map((step, i) => ({ step, count: counts[i] ?? 0 }))
  return { yesterdayRate, normalRate, stallStep: biggestDrop(paired), started }
}

export function funnelSentence(input: {
  funnelName: string
  yesterdayRate: number | null
  normalRate: number | null
  stallStep: string | null
  started: number
}): string {
  const name = journey(input.funnelName)
  if (input.started === 0 || input.yesterdayRate == null) {
    return `Nobody started ${name} yesterday.`
  }
  const yesterday = inTen(input.yesterdayRate)
  if (input.normalRate == null) {
    return `Yesterday, ${yesterday} in 10 people finished ${name}. A normal day shows up once more days have passed.`
  }
  const normal = inTen(input.normalRate)
  if (yesterday < normal) {
    const stall = input.stallStep ? ` They stopped at ${stepLabel(input.stallStep)}.` : ''
    return `On a normal day, ${normal} in 10 people finish ${name}. Yesterday it was ${yesterday} in 10.${stall}`
  }
  if (yesterday > normal) {
    return `On a normal day, ${normal} in 10 people finish ${name}. Yesterday it was ${yesterday} in 10.`
  }
  return `Yesterday matched a normal day: ${yesterday} in 10 people finished ${name}.`
}
