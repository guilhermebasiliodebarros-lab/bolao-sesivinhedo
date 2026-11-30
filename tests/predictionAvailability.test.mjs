import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canEditPrediction } from '../src/utils/predictionAvailability.js'

test('an open game accepts predictions before and after its scheduled time regardless of any legacy cutoff', () => {
  const game = { status: 'aberto', dataHora: '2020-11-10T10:00', limitePalpites: '2020-11-10T09:55' }
  for (const dataHora of [game.dataHora, '2099-11-10T10:00', new Date(game.dataHora), { toDate: () => new Date(game.dataHora) }]) {
    assert.equal(canEditPrediction({ ...game, dataHora }), true)
  }
  assert.equal(canEditPrediction({ status: 'open', dateTime: game.dataHora }), true)
})

test('a started, finished, unavailable or undated game never accepts predictions', () => {
  const game = { status: 'aberto', dataHora: '2099-11-10T10:00' }
  for (const fields of [
    { startedAt: new Date() }, { liveStatus: 'live' }, { liveStatus: 'finished' }, { predictionsLocked: true },
    { status: 'encerrado' }, { status: 'finalizado' }, { deletionPending: true }, { dataHora: '' }, { dataHora: 'invalid' },
    { matchCondition: 'postponed' }, { matchCondition: 'cancelled' }, { matchCondition: 'walkover' },
  ]) assert.equal(canEditPrediction({ ...game, ...fields }), false)
})
