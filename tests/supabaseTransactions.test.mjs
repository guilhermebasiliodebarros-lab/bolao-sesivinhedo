import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { documentKey, encodeDocument, decodeDocument } from '../src/utils/realtimeDocuments.js'

registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/services/realtimeDatabase.js')) {
      if (specifier === 'firebase/auth') return { url: 'test:supabase-auth', shortCircuit: true }
      if (specifier === '../config/database.js') return { url: 'test:supabase-config', shortCircuit: true }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url === 'test:supabase-auth') return { format: 'module', source: "export const getAuth = () => ({ currentUser: { getIdTokenResult: async () => ({claims:{role:'authenticated'},token:'test-token'}) } })", shortCircuit: true }
    if (url === 'test:supabase-config') return { format: 'module', source: "export const usesSupabase=true; export const usesDatabaseEmulator=false; export const realtimeDatabaseUrl=''; export const supabaseUrl='https://test.supabase.co'; export const supabasePublishableKey='sb_publishable_test'", shortCircuit: true }
    return next(url, context)
  },
})
const { runTransaction, doc } = await import('../src/services/realtimeDatabase.js')

test('two simultaneous Supabase score writes retry conflicts, preserve both events and transfer only touched documents', async () => {
  let revision = 0, conflicts = 0
  const calls = [], documents = new Map()
  const set = (path, data) => documents.set(documentKey(path), { path, value: encodeDocument(data) })
  set('games/match', { liveScoreA: 0, liveScoreB: 0 })
  for (let index = 0; index < 300; index++) set(`teams/team/players/${index}`, { nome: `Player ${index}` })
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body)
    assert.equal(options.headers.Authorization, 'Bearer test-token')
    calls.push({ url: String(url), body })
    if (String(url).endsWith('/interclasse_read_documents')) {
      assert(Array.isArray(body.p_keys), 'transactions must request metadata or specific keys, never the entire database')
      if (body.p_expected != null && String(body.p_expected) !== String(revision)) {
        conflicts++
        return Response.json({ conflict: true })
      }
      return Response.json({ etag: String(revision), value: Object.fromEntries(body.p_keys.filter((key) => documents.has(key)).map((key) => [key, documents.get(key)])) })
    }
    if (String(body.p_expected) !== String(revision)) { conflicts++; return Response.json({ conflict: true }) }
    for (const change of body.p_changes) change.deleted ? documents.delete(change.key) : documents.set(change.key, { path: change.path, value: change.value })
    revision++
    return Response.json({ etag: String(revision) })
  }
  const database = { app: {} }, game = doc(database, 'games', 'match')
  try {
    await Promise.all(['one', 'two'].map((id) => runTransaction(database, async (transaction) => {
      const snapshot = await transaction.get(game)
      transaction.update(game, { liveScoreA: snapshot.data().liveScoreA + 1 })
      transaction.set(doc(database, 'games', 'match', 'events', id), { kind: 'goal' })
    })))
    assert.equal(decodeDocument(documents.get(documentKey('games/match')).value).liveScoreA, 2)
    assert(documents.has(documentKey('games/match/events/one')))
    assert(documents.has(documentKey('games/match/events/two')))
    assert(conflicts > 0)
    const commits = calls.filter((call) => call.body.p_changes)
    assert(commits.every((call) => call.body.p_changes.length === 2 && !JSON.stringify(call.body).includes('Player')))
    assert.equal(documents.size, 303)
  } finally { globalThis.fetch = originalFetch }
})

test('a denied Supabase write fails without returning a successful score', async () => {
  const originalFetch = globalThis.fetch
  let writes = 0
  globalThis.fetch = async (url) => String(url).endsWith('/interclasse_commit_documents')
    ? (writes++, Response.json({ message: 'permission denied' }, { status: 403 }))
    : Response.json({ etag: '0', value: {} })
  const database = { app: {} }
  try {
    await assert.rejects(runTransaction(database, async (transaction) => { transaction.set(doc(database, 'games', 'new-match'), { liveScoreA: 1 }) }), { code: 'permission-denied' })
    assert.equal(writes, 1)
  } finally { globalThis.fetch = originalFetch }
})
