import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLocalTestSession } from '../src/utils/localTestSession.js'
import { matchPeriod } from '../src/utils/matchPeriods.js'
import { SCHOOL_CLASSES } from '../src/utils/schoolClasses.js'
import { matchDecadeIdentities } from '../src/utils/decadeIdentities.js'

function setup() {
  let time = new Date('2026-11-13T15:00:00Z').getTime(), serial = 0
  const session = createLocalTestSession({ now: () => new Date(time) })
  const game = (id = 'teste-futebol-1') => session.getSnapshot().games.find((item) => item.id === id)
  async function score(id, side = 'A', value = 1) {
    const current = game(id)
    const report = await session.api.loadMatchReport(current)
    const player = side === 'A' ? report.playersA[0] : report.playersB[0]
    await session.api.recordLiveEvent({ gameId: id, requestId: `score-test-${++serial}`, side, value, playerId: player.id, expectedScoreRevision: current.scoreRevision })
  }
  return { session, game, score, tick: (ms) => { time += ms } }
}

test('in-app sessions cannot accept official IDs and never share games or changes with another test session', async () => {
  const first = setup(), second = setup()
  const original = structuredClone(first.session.getSnapshot())
  await assert.rejects(first.session.api.recordLiveEvent({ gameId: 'official-game', side: 'A', value: 1, requestId: 'official-score', expectedScoreRevision: 0 }), /somente os jogos fictícios/)
  await assert.rejects(first.session.api.saveDisciplinaryRecord('official-team', { gameId: 'official-game' }), /somente os jogos fictícios/)
  assert.throws(() => first.session.advance('official-game'), /somente os jogos fictícios/)
  assert.deepEqual(first.session.getSnapshot(), original)
  await first.score('teste-futebol-1')
  assert.equal(first.game().liveScoreA, 1); assert.equal(second.game().liveScoreA, 0)
  first.session.reset()
  assert.equal(first.game().liveScoreA, 0)
  assert.equal(first.session.getSnapshot().games.length, 6)
})

test('local goals, cards, corrections and undo preserve author statistics and unrelated cards', async () => {
  const { session, game, score } = setup()
  session.advance(game().id, 7 * 60)
  await score(game().id)
  assert.deepEqual(game().scorerStats[0].minutes, [7])
  assert.equal(game().scorerStats[0].playerName, 'Ana')
  const report = await session.api.loadMatchReport(game())
  const card = await session.api.saveDisciplinaryRecord(game().teamIdB, { gameId: game().id, playerId: report.playersB[0].id, type: 'yellow', reason: 'Teste de cartão.' })
  assert.equal(game().publicCardEvents[0].playerName, 'Carla')
  await score(game().id)
  await session.api.undoLiveEvent({ gameId: game().id, eventId: game().lastScoreEventId, expectedScoreRevision: game().scoreRevision })
  assert.equal(game().liveScoreA, 1); assert.equal(game().publicCardEvents.length, 1)
  await session.api.correctLiveEvent({ gameId: game().id, eventId: game().lastScoreEventId, requestId: 'correction-local', action: 'transfer', playerId: report.playersB[0].id, expectedScoreRevision: game().scoreRevision })
  assert.equal(game().liveScoreA, 0); assert.equal(game().liveScoreB, 1)
  assert.equal(game().scorerStats[0].playerName, 'Carla')
  await session.api.resolveDisciplinaryRecord({ teamId: game().teamIdB, recordId: card, status: 'void', reason: 'Correção do teste.', expectedRevision: 1 })
  assert.equal(game().publicCardEvents.length, 0)
})

test('local clock and period controls preserve accumulated goal minutes and disallow new scores during the interval', async () => {
  const { session, game, score, tick } = setup()
  tick(425000)
  await session.api.changeMatchPeriod({ gameId: game().id, action: 'interval', expectedRevision: 0, expectedClockRevision: 0 })
  await assert.rejects(score(game().id), /próximo período/)
  tick(300000)
  await session.api.changeMatchPeriod({ gameId: game().id, action: 'next', expectedRevision: 1, expectedClockRevision: 1 })
  assert.equal(matchPeriod(game(), new Date('2026-11-13T15:12:05Z')).elapsedMs, 0)
  tick(65000)
  await score(game().id)
  assert.deepEqual(game().scorerStats[0].minutes, [8])
  assert.equal(game().period.number, 2)
  await session.api.controlMatchClock({ gameId: game().id, action: 'pause', expectedRevision: 2 })
  await session.api.controlMatchClock({ gameId: game().id, action: 'reset', expectedRevision: 3 })
  tick(60000)
  assert.equal(matchPeriod(game(), new Date('2026-11-13T15:14:10Z')).elapsedMs, 0)
  assert.deepEqual(game().clock, { elapsedMs: 425000, runningSince: null, revision: 4 })
  assert.equal(game().liveScoreA, 1)
  assert.deepEqual(game().scorerStats[0].minutes, [8])
})

test('two basketball games and volleyball points and sets stay independent in the local preview', async () => {
  const { session, game, score } = setup()
  for (const value of [3, 2, 1]) await score('teste-basquete-1', 'A', value)
  await score('teste-basquete-2', 'B', 2)
  assert.equal(game('teste-basquete-1').liveScoreA, 6)
  assert.equal(game('teste-basquete-2').liveScoreB, 2)
  assert.equal(game('teste-basquete-1').liveScoreB, 0)
  for (let i = 0; i < 25; i++) await score('teste-volei-1')
  for (let i = 0; i < 23; i++) await score('teste-volei-1', 'B')
  const current = game('teste-volei-1')
  await session.api.recordLiveEvent({ gameId: current.id, requestId: 'end-test-set', kind: 'set', expectedScoreRevision: current.scoreRevision })
  assert.equal(game(current.id).liveScoreA, 1)
  assert.deepEqual(game(current.id).setScores, [{ a: 25, b: 23 }])
  assert.deepEqual(game(current.id).currentSet, { a: 0, b: 0 })
  assert.equal(game('teste-volei-2').liveScoreA, 0)
})

test('local forced closure handles inconsistent volleyball partials, keeps an audit and hides only that fixture', async () => {
  const { session, game } = setup()
  const id = 'teste-volei-1', other = structuredClone(game('teste-volei-2'))
  const partials = [{ a: 6, b: 15 }, { a: 4, b: 15 }, { a: 6, b: 15 }]
  await session.api.updateLiveScore({ gameId: id, placarA: 1, placarB: 2, setScores: partials, expectedScoreRevision: game(id).scoreRevision })
  const input = { gameId: id, placarA: 1, placarB: 2, expectedScoreRevision: game(id).scoreRevision }
  await assert.rejects(session.api.finalizeGame(input), /não correspondem/)
  await session.api.finalizeGame({ ...input, force: true, forceReason: 'Comissão confirmou o resultado' })
  assert.equal(game(id).status, 'finalizado')
  assert.equal(game(id).hideFromScoreboard, true)
  assert.equal(game(id).clock.runningSince, null)
  assert.deepEqual(game(id).forcedClosure.before.setScores, partials)
  assert.deepEqual(game(id).setScores, [])
  assert.deepEqual(game('teste-volei-2'), other)
})

test('local presence removes absent goal authors and finalizing a fixture never affects another match', async () => {
  const { session, game, score } = setup()
  const report = await session.api.loadMatchReport(game())
  const sides = Object.fromEntries(['A', 'B'].map((side) => [side, { status: 'present', players: Object.fromEntries(report.attendance[side].players.map((player) => [player.id, side === 'A' ? 'absent' : 'present'])) }]))
  await session.api.saveMatchAttendance({ gameId: game().id, expectedTeamKey: report.attendance.teamKey, sides })
  await assert.rejects(score(game().id), /presente/)
  await score(game().id, 'B')
  await session.api.finalizeGame({ gameId: game().id, placarA: 0, placarB: 1, expectedScoreRevision: game().scoreRevision })
  assert.equal(game().status, 'finalizado'); assert.equal(game().clock.runningSince, null)
  assert.equal(game('teste-handebol-1').status, 'encerrado')
  await assert.rejects(score(game().id, 'B'), /encerrado/)
})

test('all fourteen classes can be previewed on either side and each fixture retains its selection after a reset', () => {
  const { session, game } = setup(), second = setup()
  const otherGame = structuredClone(game('teste-basquete-2'))
  for (const item of SCHOOL_CLASSES) {
    const opponent = item.code === '6-a' ? '6-b' : '6-a'
    session.selectTeams('teste-basquete-1', { A: item.code, B: opponent })
    assert.equal(matchDecadeIdentities(game('teste-basquete-1')).A.code, item.code)
    session.selectTeams('teste-basquete-1', { A: opponent, B: item.code })
    assert.equal(matchDecadeIdentities(game('teste-basquete-1')).B.code, item.code)
  }
  session.selectTeams('teste-basquete-1', { A: '3-a', B: '8-b' })
  session.selectTeams('teste-volei-2', { A: '1-a', B: '2-b' })
  assert.equal(matchDecadeIdentities(game('teste-basquete-1')).A.accent, '#ff69b4')
  assert.equal(matchDecadeIdentities(game('teste-basquete-1')).B.accent, '#ff69b4')
  assert.deepEqual(game('teste-basquete-2'), otherGame)
  assert.equal(second.game('teste-basquete-1').timeA, '7º A')
  session.reset()
  assert.equal(game('teste-basquete-1').timeA, '3º A')
  assert.equal(game('teste-basquete-1').timeB, '8º B')
  assert.equal(game('teste-volei-2').timeB, '2º B')
})

test('changing test teams preserves goals, cards, clock, presence and fictitious players, including undo', async () => {
  const { session, game, score } = setup()
  session.advance(game().id)
  await score(game().id)
  const report = await session.api.loadMatchReport(game())
  await session.api.saveDisciplinaryRecord(game().teamIdB, { gameId: game().id, playerId: report.playersB[0].id, type: 'yellow', reason: 'Teste de cartão.' })
  const before = structuredClone(game()), snapshot = session.getSnapshot()
  session.selectTeams(game().id, { A: '3-a', B: '8-b' })
  for (const key of ['liveScoreA', 'liveScoreB', 'liveEvents', 'publicCardEvents', 'scorerStats', 'clock', 'scoreRevision', 'attendanceSummary', 'teamIdA', 'teamIdB']) assert.deepEqual(game()[key], before[key], key)
  assert.equal(snapshot.games.find((item) => item.id === game().id).timeA, '9º A')
  assert.deepEqual(await session.api.loadMatchReport(game()), report)
  assert.equal(session.getSnapshot().teams.find((team) => team.id === game().teamIdA).nome, '3º A')
  await score(game().id, 'B')
  await session.api.undoLiveEvent({ gameId: game().id, eventId: game().lastScoreEventId, expectedScoreRevision: game().scoreRevision })
  assert.equal(game().liveScoreA, 1)
  assert.equal(game().liveScoreB, 0)
  assert.equal(game().timeA, '3º A')
  assert.equal(game().publicCardEvents.length, 1)
  session.reset()
  assert.equal(game().timeA, '3º A')
  assert.equal(game().liveScoreA, 0)
  assert.equal(game().publicCardEvents.length, 0)
  assert.equal((await session.api.loadMatchReport(game())).playersA[0].nome, 'Ana Beatriz de Teste')
})

test('team selectors reject official IDs, missing classes and duplicated opponents without changing the session', () => {
  const { session, game } = setup(), before = session.getSnapshot()
  assert.throws(() => session.selectTeams('official-game', { A: '3-a', B: '8-b' }), /somente os jogos fictícios/)
  for (const selection of [undefined, { A: '3-a' }, { A: '4-a', B: '8-b' }, { A: '3-a', B: '3-a' }]) assert.throws(() => session.selectTeams(game().id, selection), /Escolha/)
  assert.equal(session.getSnapshot(), before)
})
