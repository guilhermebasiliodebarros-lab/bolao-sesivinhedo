import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { documentKey, encodeDocument, decodeDocument } from '../src/utils/realtimeDocuments.js'
import { attendanceTeamKey } from '../src/utils/attendance.js'

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'test:supabase-firebase' || (specifier === './firebase.js' && context.parentURL?.includes('/services/'))) return { url: 'test:supabase-firebase', shortCircuit: true }
    if (specifier === '../config/database.js') return { url: 'test:supabase-config', shortCircuit: true }
    if (context.parentURL?.endsWith('/services/realtimeDatabase.js')) {
      if (specifier === 'firebase/auth') return { url: 'test:supabase-auth', shortCircuit: true }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url === 'test:supabase-auth') return { format: 'module', source: "export const getAuth = () => ({ currentUser: { getIdTokenResult: async () => ({claims:{role:'authenticated'},token:'test-token'}) } })", shortCircuit: true }
    if (url === 'test:supabase-firebase') return { format: 'module', source: 'export let db; export const setTestDatabase = (value) => { db = value }; export const auth = {currentUser: {uid:"support-test"}}', shortCircuit: true }
    if (url === 'test:supabase-config') return { format: 'module', source: "export const usesSupabase=true; export const usesRealtimeDatabase=false; export const usesDatabaseEmulator=false; export const realtimeDatabaseUrl=''; export const supabaseUrl='https://test.supabase.co'; export const supabasePublishableKey='sb_publishable_test'", shortCircuit: true }
    return next(url, context)
  },
})
const { runTransaction, doc, onSnapshot } = await import('../src/services/realtimeDatabase.js')
const { setTestDatabase } = await import('test:supabase-firebase')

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

test('concurrent cached transactions retry conflicts and never duplicate the same scoring request', async () => {
  let revision = 0, conflicts = 0, fullReads = 0
  const documentReads = []
  const path = 'games/cached', key = documentKey(path)
  const documents = new Map([[key, { path, value: encodeDocument({ liveScoreA: 0 }) }]])
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body)
    if (String(url).endsWith('/interclasse_read_documents')) {
      if (body.p_keys == null && body.p_since == null) fullReads++
      if (body.p_keys?.length) documentReads.push(body.p_keys.length)
      if (body.p_expected != null && body.p_expected !== String(revision)) return Response.json({ conflict: true })
      return Response.json({ etag: String(revision), value: Object.fromEntries((body.p_keys || [...documents.keys()]).filter((item) => documents.has(item)).map((item) => [item, documents.get(item)])) })
    }
    if (body.p_expected !== String(revision)) { conflicts++; return Response.json({ conflict: true }) }
    for (const change of body.p_changes) documents.set(change.key, { path: change.path, value: change.value })
    return Response.json({ etag: String(++revision) })
  }
  const database = { app: {} }, game = doc(database, 'games', 'cached')
  const displayed = []
  const stop = onSnapshot(game, (snapshot) => displayed.push(snapshot.data().liveScoreA))
  try {
    await new Promise((resolve) => setImmediate(resolve))
    await Promise.all(['point-one', 'point-two', 'point-one'].map((id) => runTransaction(database, async (transaction) => {
      const event = doc(database, 'games', 'cached', 'events', id)
      const [before, existing] = await Promise.all([transaction.get(game), transaction.get(event)])
      if (existing.exists()) return
      transaction.update(game, { liveScoreA: before.data().liveScoreA + 1 })
      transaction.set(event, { value: 1 })
    })))
    assert.equal(decodeDocument(documents.get(key).value).liveScoreA, 2)
    assert.equal(revision, 2, 'a duplicate event must not create a third commit')
    assert.equal(documents.size, 3)
    assert(conflicts > 0)
    assert.equal(fullReads, 1, 'only the initial live subscription may read the complete database')
    assert(documentReads.includes(2), 'concurrent game and event reads after a conflict must share one RPC')
    assert.deepEqual(displayed.slice(0, 2), [0, 1])
  } finally { stop(); globalThis.fetch = originalFetch }
})

test('resuming a basketball clock then scoring persists both changes through the Supabase service', async () => {
  const path = 'games/basketball', key = documentKey(path)
  const documents = new Map([[key, { path, value: encodeDocument({
    esporteNome: 'Basquete', sportId: 'basketball', scoringMode: 'points', timeA: '8º A', timeB: '8º B',
    status: 'encerrado', liveStatus: 'live', startedAt: new Date('2026-11-30T12:00:00Z'),
    liveScoreA: 7, liveScoreB: 4, scoreRevision: 2,
    clock: { elapsedMs: 5000, runningSince: null, revision: 3 },
  }) }]])
  let revision = 0
  const calls = [], originalFetch = globalThis.fetch
  const database = { app: {} }
  setTestDatabase(database)
  globalThis.fetch = async (url, options) => {
    assert.equal(new URL(url).hostname, 'test.supabase.co', 'clock and score requests must never reach Firebase')
    const body = JSON.parse(options.body)
    calls.push({ url: String(url), body })
    if (String(url).endsWith('/interclasse_read_documents')) return Response.json({ etag: String(revision), value: Object.fromEntries((body.p_keys || [...documents.keys()]).filter((item) => documents.has(item)).map((item) => [item, documents.get(item)])) })
    assert.equal(body.p_expected, String(revision))
    for (const change of body.p_changes) documents.set(change.key, { path: change.path, value: change.value })
    revision++
    return Response.json({ etag: String(revision) })
  }
  let stop
  const displayed = []
  try {
    const { controlMatchClock, recordLiveEvent } = await import('../src/services/firestoreService.js')
    stop = onSnapshot(doc(database, 'games', 'basketball'), (snapshot) => displayed.push(snapshot.data()))
    await new Promise((resolve) => setImmediate(resolve))
    const initialCalls = calls.length
    await controlMatchClock({ gameId: 'basketball', action: 'resume', expectedRevision: 3 })
    assert.equal(calls.length - initialCalls, 1, 'a loaded clock control only needs its atomic commit request')
    assert.equal(displayed.at(-1).clock.revision, 4)
    await recordLiveEvent({ gameId: 'basketball', requestId: 'basketball-resume-point', side: 'A', value: 3, expectedScoreRevision: 2 })
    assert.equal(calls.length - initialCalls, 2, 'a loaded basketball score only needs its atomic commit request')
    assert.equal(displayed.at(-1).liveScoreA, 10, 'the confirmed score reaches the screen before the operation resolves')
    const saved = decodeDocument(documents.get(key).value)
    assert.equal(saved.liveScoreA, 10)
    assert.equal(saved.liveScoreB, 4)
    assert.equal(saved.scoreRevision, 3)
    assert.equal(saved.clock.revision, 4)
    assert.equal(saved.clock.elapsedMs, 5000)
    assert(saved.clock.runningSince)
    assert(documents.has(documentKey('games/basketball/events/basketball-resume-point')))
    assert.equal(calls.filter((call) => call.body.p_changes).length, 2)
  } finally {
    stop?.()
    globalThis.fetch = originalFetch
    setTestDatabase(undefined)
  }
})

test('Supabase collections use a single feed to recover from timeouts and confirm that unchanged data is current', async (context) => {
  const { collection } = await import('../src/services/realtimeDatabase.js')
  const { watchSnapshot, refreshRealtimeSubscriptions } = await import('../src/services/realtime.js')
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-02T12:00:00Z') })
  const advance = async (milliseconds) => {
    context.mock.timers.tick(milliseconds)
    await new Promise((resolve) => setImmediate(resolve))
  }
  const database = { app: {} }
  const sources = ['games', 'sports', 'teams', 'announcements']
  const documents = Object.fromEntries(sources.map((source) => {
    const path = `${source}/fixture`
    return [documentKey(path), { path, value: encodeDocument({ updatedAt: new Date() }) }]
  }))
  const calls = [], states = new Map(), data = new Map(), errors = new Map()
  const originalFetch = globalThis.fetch
  let timeouts = 1
  globalThis.fetch = async (url, options) => {
    assert.equal(new URL(url).hostname, 'test.supabase.co')
    const body = JSON.parse(options.body)
    calls.push(body)
    if (timeouts > 0) {
      timeouts--
      return Response.json({ code: '57014', message: 'canceling statement due to statement timeout' }, { status: 500 })
    }
    return Response.json(body.p_since === null
      ? { etag: '1', incremental: false, value: documents }
      : { etag: '1', incremental: true, value: {} })
  }
  const stops = sources.map((source) => watchSnapshot(collection(database, source),
    (snapshot) => data.set(source, [...(data.get(source) || []), snapshot.size]),
    (error) => errors.set(source, error),
    (_connected, info) => states.set(source, info),
  ))
  try {
    await advance(0)
    assert.equal(states.get('games').state, 'reconnecting')
    assert.equal(data.has('games'), false)
    await advance(2000)
    assert.deepEqual(data.get('games'), [1], 'the panel loads when the first timeout clears')
    for (let poll = 0; poll < 32; poll++) await advance(2000)
    assert.equal(calls.length, 34, 'each poll serves every collection, including past the old recovery timers')
    assert.equal(calls[0].p_since, null)
    assert.equal(calls[1].p_since, null)
    assert(calls.slice(2).every((body) => body.p_since === '1' && body.p_prefix === null && body.p_keys === null))
    for (const source of sources) {
      assert.deepEqual(data.get(source), [1])
      assert.equal(states.get(source).lastServerAt, Date.now())
    }

    timeouts = 2
    await advance(2000)
    await advance(2000)
    assert.equal(calls.length, 36)
    assert.equal(states.get('games').state, 'reconnecting')
    assert.equal(errors.get('games').code, 'unavailable')
    await advance(3999)
    assert.equal(calls.length, 36, 'repeated timeouts increase the delay before retrying')
    await advance(1)
    for (const source of sources) {
      assert.equal(errors.get(source), null)
      assert.equal(states.get(source).state, 'live')
      assert.deepEqual(data.get(source), [1])
    }
    assert.equal(calls.length, 37)

    refreshRealtimeSubscriptions()
    assert.equal(states.get('games').state, 'syncing', 'cached data does not confirm the new request')
    await advance(0)
    assert.equal(calls.length, 38, 'manual verification still uses a single request')
    assert.equal(states.get('games').state, 'live')
  } finally {
    stops.forEach((stop) => stop())
    globalThis.fetch = originalFetch
  }
})

test('a prepared volleyball start uses the confirmed snapshot for checks and needs just one write when the area is free', async () => {
  const { saveGamePreparation, startPreparedGames } = await import('../src/services/firestoreService.js')
  const sportId = 'volleyball'
  const next = { sportId, esporteNome: 'Vôlei', timeA: '1º A', timeB: '2º B', teamIdA: 'team-a', teamIdB: 'team-b', status: 'encerrado', turno: 'manha',
    dataHora: '2026-12-02T10:20', venue: 'Quadra', venueArea: 'Meia Quadra B', vestA: 'Amarelo', vestB: 'Azul' }
  const active = { ...next, timeA: '3º A', timeB: '9º A', teamIdA: 'older-a', teamIdB: 'older-b', liveStatus: 'live' }
  const documents = new Map()
  const insert = (path, value) => documents.set(documentKey(path), { path, value: encodeDocument(value) })
  insert('games/next', next)
  insert('games/active', active)
  insert('sports/volleyball', { nome: 'Vôlei', scoringMode: 'sets' })
  for (const [side, name] of [['a', next.timeA], ['b', next.timeB]]) {
    insert(`teams/team-${side}`, { nome: name, sportId, turno: 'manha', playerCount: 1 })
    insert(`teams/team-${side}/players/player-${side}`, { nome: `Jogador fictício ${side}` })
  }
  let revision = 0
  const calls = [], originalFetch = globalThis.fetch
  const database = { app: {} }
  setTestDatabase(database)
  globalThis.fetch = async (url, options) => {
    assert.equal(new URL(url).hostname, 'test.supabase.co')
    const body = JSON.parse(options.body)
    calls.push(body)
    if (String(url).endsWith('/interclasse_read_documents')) return Response.json({ etag: String(revision), value: Object.fromEntries(documents) })
    assert.equal(body.p_expected, String(revision))
    body.p_changes.forEach(({ key, path, value }) => documents.set(key, { path, value }))
    return Response.json({ etag: String(++revision) })
  }
  const preparation = { expectedTeamKey: attendanceTeamKey(next), venue: next.venue, venueArea: next.venueArea, vestA: next.vestA, vestB: next.vestB,
    sides: { A: { status: 'present', players: { 'player-a': 'present' } }, B: { status: 'present', players: { 'player-b': 'present' } } } }
  const stop = onSnapshot(doc(database, 'games', 'next'), () => {})
  try {
    await new Promise((resolve) => setImmediate(resolve))
    await saveGamePreparation('next', preparation)
    assert.equal(calls.length, 2, 'preparing uses the complete feed and one write')
    await assert.rejects(startPreparedGames(['next']), /3º A × 9º A.*Meia Quadra B/)
    assert.equal(calls.length, 2, 'an occupied area is detected on the confirmed snapshot')
    await saveGamePreparation('next', { ...preparation, venueArea: 'Meia Quadra A' })
    await startPreparedGames(['next'])
    assert.equal(calls.length, 4)
    assert.equal(decodeDocument(documents.get(documentKey('games/next')).value).liveStatus, 'live')
    assert.deepEqual(decodeDocument(documents.get(documentKey('games/active')).value), active)
  } finally {
    stop()
    globalThis.fetch = originalFetch
    setTestDatabase(undefined)
  }
})
