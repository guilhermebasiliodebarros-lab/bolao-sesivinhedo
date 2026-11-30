import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getGameStageLabel } from '../src/utils/game.js'
import { getCalendarDays, groupCalendarDays } from '../src/utils/calendarExplorer.js'

const game = (id, dataHora, extra = {}) => ({ id, dataHora, sportId: 'futsal', esporteNome: 'Futsal', fase: 'Fase de grupos', turno: 'manha', rodada: `Jogo ${id}`, ...extra })

test('prediction cards follow kickoff order across sports, keep match labels and group by day', () => {
  const games = [game('3', '2026-12-01T07:30'), game('2', '2026-11-30T08:00'), game('1', '2026-11-30T07:30', { sportId: 'basquete', esporteNome: 'Basquete' })]
  const before = structuredClone(games)
  const groups = groupCalendarDays(games)
  assert.deepEqual(groups.map((group) => group.id), ['2026-11-30', '2026-12-01'])
  assert.deepEqual(groups.map((group) => group.games.map((item) => item.id)), [['1', '2'], ['3']])
  assert.match(getGameStageLabel(groups[0].games[1]), /Jogo 2/)
  assert.deepEqual(games, before)
})

test('the date filter lists unique school-local dates and skips games with no time', () => {
  const games = [game('2', '2026-12-01T04:00:00Z'), game('1', '2026-12-01T02:00:00Z'), game('3', '2026-11-30T16:00'), game('4', '')]
  assert.deepEqual(getCalendarDays(games), ['2026-11-30', '2026-12-01'])
  assert.equal(groupCalendarDays(games).at(-1).id, 'undated')
})
