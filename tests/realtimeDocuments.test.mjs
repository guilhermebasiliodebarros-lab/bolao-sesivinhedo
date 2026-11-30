import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeDocument, documentKey, encodeDocument, mergeDocument, serverTimeMarker, updateDocument } from '../src/utils/realtimeDocuments.js'

test('recovered documents retain null scores, empty event lists, player names and timestamps', () => {
  const time = new Date('2026-11-30T09:00:00-03:00')
  const data = { nome: 'João Antônio', placarA: null, liveScoreA: 0, liveEvents: [], setScores: [], attendance: { A: null }, dataHora: time }
  assert.deepEqual(decodeDocument(encodeDocument(data)), data)
  const encoded = encodeDocument({ updatedAt: { [serverTimeMarker]: true }, previous: { toMillis: () => time.getTime() } }, time.getTime() + 1000)
  assert.deepEqual(decodeDocument(encoded), { updatedAt: new Date(time.getTime() + 1000), previous: time })
})

test('document keys retain unique Unicode paths and allow isolated collection-prefix reads', () => {
  const prefix = documentKey('games/')
  assert.notEqual(documentKey('games/ação'), documentKey('games/acao'))
  assert(documentKey('games/ação').startsWith(prefix))
  assert(!documentKey('games-extra/id').startsWith(prefix))
  assert(!/[.#$[\]/]/.test(documentKey('teams/7º B/players/João')))
})

test('merge and dotted updates preserve unrelated scores and nested fields without mutating the old snapshot', () => {
  const previous = { scores: { A: 2, B: 1 }, report: { signed: false }, placarA: null, events: ['goal'] }
  const merged = mergeDocument(previous, { scores: { A: 3 }, events: [] })
  assert.deepEqual(merged, { scores: { A: 3, B: 1 }, report: { signed: false }, placarA: null, events: [] })
  assert.deepEqual(updateDocument(previous, { 'scores.B': 2, report: null }), { scores: { A: 2, B: 2 }, report: null, placarA: null, events: ['goal'] })
  assert.deepEqual(previous.scores, { A: 2, B: 1 })
  assert.deepEqual(previous.report, { signed: false })
})
