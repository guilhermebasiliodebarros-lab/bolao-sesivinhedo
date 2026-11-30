import { test } from 'node:test'
import assert from 'node:assert/strict'
import { finalSetScores, validateSportScores } from '../src/utils/sportRules.js'

const game = { esporteNome: 'Vôlei', scoringMode: 'sets' }
test('optional empty volleyball rows do not become tied played sets', () => {
  assert.deepEqual(finalSetScores(game, 2, 0, [{ a: 15, b: 8 }, { a: 15, b: 10 }, { a: 0, b: 0 }]), [{ a: 15, b: 8 }, { a: 15, b: 10 }])
  assert.deepEqual(finalSetScores(game, 1, 2, [{ a: 0, b: 0 }]), [])
  assert.throws(() => finalSetScores(game, 1, 2, [{ a: 15, b: 15 }]), /empatada/)
})

test('inconsistent volleyball partials have a distinct error and administrative closure never fabricates replacement points', () => {
  const wrongPartials = [{ a: 6, b: 15 }, { a: 4, b: 15 }, { a: 6, b: 15 }]
  assert.throws(() => finalSetScores(game, 1, 2, wrongPartials), /não correspondem/)
  assert.deepEqual(finalSetScores(game, 1, 2, wrongPartials, { force: true }), [])
  const valid = [{ a: 6, b: 15 }, { a: 15, b: 4 }, { a: 6, b: 15 }]
  assert.deepEqual(finalSetScores(game, 1, 2, valid, { force: true }), valid)
  assert.throws(() => validateSportScores(game, 1, 1, { final: true }), /vencer 2/)
})
