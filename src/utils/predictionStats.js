import { getMatchCondition } from './match.js'
import { predictionsLockedByMatch } from './predictionAvailability.js'

export function canRevealPredictionStats(game) {
  return getMatchCondition(game) === 'normal' && predictionsLockedByMatch(game)
}

export function predictionPercentages(stats) {
  const counts = ['teamA', 'draw', 'teamB'].map((key) => Math.max(0, Number(stats?.[key]) || 0))
  const total = counts.reduce((sum, count) => sum + count, 0)
  if (!total) return { teamA: 0, draw: 0, teamB: 0, total: 0 }
  const raw = counts.map((count) => count * 100 / total), rounded = raw.map(Math.floor)
  const order = raw.map((value, index) => ({ fraction: value - rounded[index], index })).sort((a, b) => b.fraction - a.fraction || a.index - b.index)
  const remainder = 100 - rounded.reduce((sum, value) => sum + value, 0)
  for (let index = 0; index < remainder; index++) rounded[order[index].index]++
  return { teamA: rounded[0], draw: rounded[1], teamB: rounded[2], total }
}
