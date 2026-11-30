import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { record } from './lib/firestore-rest.mjs'
import { buildRosterSyncPlan, REGISTRATION_SPORTS } from './lib/roster-sync.mjs'
import { documentKey, encodeDocument } from '../src/utils/realtimeDocuments.js'
import { nameKey } from '../src/utils/rosterImport.js'

// All inputs and outputs remain in the ignored artifacts directory. No student data
// is bundled in the public site. This script prepares a new database without changing Firestore.
const directory = 'artifacts/rehearsal/realtime-recovery'
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const base = read('artifacts/rehearsal/official-schedule/bolao-sesivinhedo/before-2026-11-27T15-16-55-715Z.json')
assert.equal(base.project, 'bolao-sesivinhedo')
const documents = new Map()
function loadRaw(item) {
  if (!item?.name || !item.fields) return
  const path = item.name.split('/documents/')[1]
  const { id: _id, ...data } = record(item)
  documents.set(path, data)
}
for (const collection of ['sports', 'teams', 'games']) base.snapshot[collection].forEach(loadRaw)
const schedule = read('artifacts/rehearsal/official-schedule/bolao-sesivinhedo/plan.json')
for (const change of schedule.changes) {
  const path = `${change.collection}/${change.id}`
  documents.set(path, { ...documents.get(path), ...change.fields })
}
const rosterPlan = read('artifacts/rehearsal/rosters-2026/bolao-sesivinhedo/plan.json')
for (const change of rosterPlan.changes) documents.set(change.path, { ...documents.get(change.path), ...change.fields })
for (const path of [
  'artifacts/rehearsal/rosters-2026/7b-regulamentos/before-2026-11-27T15-52-12-230Z.json',
  'artifacts/rehearsal/rosters-2026/8b/before-2026-11-27T16-04-53-563Z.json',
]) {
  const backup = read(path)
  assert.equal(backup.project, base.project)
  Object.values(backup.before).flat().forEach(loadRaw)
}
const rows = (collection) => [...documents].filter(([path]) => path.split('/').slice(0, -1).join('/') === collection).map(([path, data]) => ({ ...data, id: path.split('/').at(-1) }))
const supplied = read(join(directory, 'rosters.local.json'))
const manifest = {
  version: 1,
  source: { file: 'Inscrições 7B e 8B fornecidas pela organização', sha256: createHash('sha256').update(JSON.stringify(supplied)).digest('hex') },
  groups: supplied.extra.map((group) => ({ classCode: group.classCode, sport: group.sport, sourcePages: [], players: [...group.starters.map((nome) => ({ nome, posicao: 'Titular' })), ...(group.reserves || []).map((nome) => ({ nome, posicao: 'Reserva' }))] })),
}
const players = [...documents].filter(([path]) => path.includes('/players/')).map(([path, data]) => ({ ...data, id: path.split('/').at(-1), teamId: path.split('/')[1] }))
const extraPlan = buildRosterSyncPlan({ sports: rows('sports'), teams: rows('teams'), players }, manifest)
for (const change of extraPlan.changes) documents.set(change.path, { ...documents.get(change.path), ...change.fields })
documents.set('operations/atividade-cultural-2026-12-04-8-b', { nome: 'Apresentação Cultural · 8º B', turma: '8º B', turno: 'tarde', participantes: supplied.culture, data: '2026-12-04', recoverySource: 'Lista fornecida pela organização' })

const compiled = readFileSync(join(directory, 'Regulamentos_Quatro_Modalidades.docx.local.txt'), 'utf8')
const sportText = {
  handebol: readFileSync(join(directory, 'Regulamento_Handebol.docx.local.txt'), 'utf8'),
  volei: readFileSync(join(directory, 'Regulamento_V%C3%B4lei.docx.local.txt'), 'utf8'),
  futsal: compiled.slice(compiled.indexOf('\nFUTSAL\n'), compiled.indexOf('\nBASQUETE 3X3\n')).trim(),
  basquete: compiled.slice(compiled.indexOf('\nBASQUETE 3X3\n'), compiled.indexOf('\nVÔLEI\n')).trim(),
}
for (const [key, text] of Object.entries(sportText)) {
  assert(text.length > 500 && text.length < 10000, `Regulamento incompleto: ${key}`)
  const sports = rows('sports').filter((sport) => REGISTRATION_SPORTS[key].aliases.includes(nameKey(sport.nome)))
  assert.equal(sports.length, 1, `Modalidade para regulamento: ${key}`)
  const path = `sports/${sports[0].id}`
  documents.set(path, { ...documents.get(path), regulation: { participation: '', classification: '', tieBreak: '', walkover: '', notes: text }, regulationRevision: 1 })
}
for (const team of rows('teams')) {
  const count = [...documents.keys()].filter((path) => path.startsWith(`teams/${team.id}/players/`)).length
  documents.set(`teams/${team.id}`, { ...documents.get(`teams/${team.id}`), playerCount: count })
}
assert.equal(rows('games').length, 156)
assert.equal(extraPlan.expectedPlayers.length, 74)
const receipt = {
  project: base.project,
  preparedAt: new Date().toISOString(),
  sourceBackup: base.createdAt,
  scoresRequireReview: true,
  predictionMigration: 'Preservados no Firestore. Bolão suspenso até recuperar a leitura e conciliar os dados.',
  games: rows('games').length,
  teams: rows('teams').length,
  sports: rows('sports').length,
  players: [...documents.keys()].filter((path) => path.includes('/players/')).length,
  sourceRosterPlayers: rosterPlan.expectedPlayers.length,
  recovered7B8B: extraPlan.expectedPlayers.length,
}
documents.set('operations/realtime-recovery', receipt)
const wire = Object.fromEntries([...documents].map(([path, data]) => [documentKey(path), { path, value: encodeDocument(data) }]))
writeFileSync(join(directory, 'seed.local.json'), JSON.stringify(wire))
writeFileSync(join(directory, 'receipt.local.json'), JSON.stringify(receipt, null, 2))
console.log(JSON.stringify(receipt))
