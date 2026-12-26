import { buildDailyListeningChartModel } from '@/lib/stats/dailyListeningChartModel'

describe('Daily listening streak', () => {
  const days = {
    '2026-03-30': 60,
    '2026-03-31': 0,
    '2026-04-01': 1,
    '2026-04-02': 60,
    '2026-04-03': 60,
    '2026-04-04': 60,
    '2026-04-05': 60,
    '2026-04-06': 60,
    '2026-04-07': 60,
    '2026-04-08': 60,
    '2026-04-09': 60
  }

  it('counts consecutive listening beyond the seven days shown on the chart', () => {
    const model = buildDailyListeningChartModel(days, new Date(2026, 3, 9))

    expect(model.series).to.have.length(7)
    expect(model.totalMinutes).to.equal(7)
    expect(model.streakDays).to.equal(9)
  })

  it('keeps the streak through yesterday until listening starts today', () => {
    const model = buildDailyListeningChartModel(days, new Date(2026, 3, 10))

    expect(model.streakDays).to.equal(9)
  })
})
