import { describe, it, expect } from 'vitest'
import {
  duplicateSentence,
  failedSentence,
  funnelSentence,
  identitySentence,
  peopleSentence,
  summarizeFunnel,
} from '../copy'

describe('briefing sentences', () => {
  it('says how many people used the app', () => {
    expect(peopleSentence(4016)).toBe('Yesterday 4,016 people used the app.')
    expect(peopleSentence(1)).toBe('Yesterday 1 person used the app.')
  })

  it('says a second send was counted once', () => {
    expect(duplicateSentence(86)).toBe(
      'In the last 7 days, 86 reports were sent a second time. Each of those actions was counted once.',
    )
    expect(duplicateSentence(0)).toBe('Reports that arrive twice are counted once.')
  })

  it('names the step where signup fell behind a normal day', () => {
    expect(funnelSentence({
      funnelName: 'Signup Funnel',
      yesterdayRate: 0.4,
      normalRate: 0.6,
      stallStep: 'first_project_created',
      started: 50,
    })).toBe(
      'On a normal day, 6 in 10 people finish signup. Yesterday it was 4 in 10. They stopped at creating the first project.',
    )
  })

  it('says a visitor who made an account counts once', () => {
    expect(identitySentence(12)).toBe(
      '12 visitors later made an account. Each one counts as a single person.',
    )
    expect(identitySentence(0)).toBe(
      'When a visitor later makes an account, they stay one person in these numbers.',
    )
  })

  it('says which reports never landed', () => {
    expect(failedSentence(12)).toBe('12 reports from the app never landed.')
    expect(failedSentence(0)).toBe('Every report the app sent has landed.')
  })
})

describe('summarizeFunnel', () => {
  it('compares yesterday with the days before it and finds the biggest drop', () => {
    const summary = summarizeFunnel(
      ['signup_started', 'signup_completed', 'first_project_created'],
      [
        { day: '2026-11-30', counts: [10, 8, 4] },
        { day: '2026-11-29', counts: [10, 9, 6] },
      ],
      '2026-11-30',
    )
    expect(summary.started).toBe(10)
    expect(summary.yesterdayRate).toBe(0.4)
    expect(summary.normalRate).toBe(0.6)
    expect(summary.stallStep).toBe('first_project_created')
  })
})
