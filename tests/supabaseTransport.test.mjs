import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSupabaseTransport } from '../src/services/supabaseTransport.js'

const flush = () => new Promise((resolve) => setImmediate(resolve))
test('shared Supabase polling applies changed and deleted documents and releases its timer', async () => {
  const timers = new Map(), requests = [], snapshots = []
  let nextTimer = 0, version = 0
  const connection = createSupabaseTransport({ url: 'https://test.supabase.co', publishableKey: 'sb_publishable_test', getToken: async () => 'token', environment: {
    visible: () => true, online: () => true,
    setTimeout: (fn) => { const id = ++nextTimer; timers.set(id, fn); return id }, clearTimeout: (id) => timers.delete(id),
  }, request: async (_url, options) => {
    const body = JSON.parse(options.body); requests.push(body)
    return Response.json(version ? { etag: '1', incremental: true, value: { b: { path: 'games/b', value: '{}' } }, deleted: ['a'] } : { etag: '0', incremental: false, value: { a: { path: 'games/a', value: '{}' } }, deleted: [] })
  } })
  const first = connection.listen((state) => snapshots.push(Object.keys(state)), assert.fail)
  const second = connection.listen(() => {}, assert.fail)
  await flush()
  assert.equal(requests.length, 1)
  assert.deepEqual(snapshots.at(-1), ['a'])
  version = 1
  const [id, tick] = [...timers][0]; timers.delete(id); tick(); await flush()
  assert.equal(requests[1].p_since, '0')
  assert.deepEqual(snapshots.at(-1), ['b'])
  first(); second()
  assert.equal(timers.size, 0)
})

test('missing authentication never sends a Supabase network request', async () => {
  let calls = 0
  const connection = createSupabaseTransport({ url: 'https://test.supabase.co', publishableKey: 'sb_publishable_test', getToken: async () => null, request: async () => { calls++; return Response.json({}) } })
  await assert.rejects(connection.request(), { code: 'permission-denied' })
  assert.equal(calls, 0)
})

test('concurrent identical reads share an RPC only while pending and within the same login', async () => {
  const requests = []
  let token = 'first-token'
  const connection = createSupabaseTransport({ url: 'https://test.supabase.co', publishableKey: 'sb_publishable_test', getToken: async () => token,
    request: async (_url, { headers }) => new Promise((resolve) => requests.push({ resolve, authorization: headers.Authorization })),
  })
  const first = connection.request('/match'), duplicate = connection.request('/match')
  await flush()
  assert.equal(requests.length, 1)
  token = 'second-token'
  const otherSession = connection.request('/match')
  await flush()
  assert.deepEqual(requests.map((call) => call.authorization), ['Bearer first-token', 'Bearer second-token'])
  requests[0].resolve(Response.json({ etag: '1', value: { match: entry(1) } }))
  requests[1].resolve(Response.json({ etag: '2', value: { match: entry(2) } }))
  assert.deepEqual(await Promise.all([first, duplicate, otherSession]), [
    { etag: '1', value: entry(1) }, { etag: '1', value: entry(1) }, { etag: '2', value: entry(2) },
  ])
  const fresh = connection.request('/match')
  await flush()
  assert.equal(requests.length, 3)
  requests[2].resolve(Response.json({ etag: '3', value: { match: entry(3) } }))
  assert.equal((await fresh).etag, '3')
})

function liveTransport(request) {
  const timers = new Map()
  let nextTimer = 0
  const connection = createSupabaseTransport({ url: 'https://test.supabase.co', publishableKey: 'sb_publishable_test', getToken: async () => 'token', request, environment: {
    visible: () => true, online: () => true,
    setTimeout: (fn, delay) => { const id = ++nextTimer; timers.set(id, { fn, delay }); return id }, clearTimeout: (id) => timers.delete(id),
  } })
  const tick = () => { const [id, { fn }] = [...timers][0]; timers.delete(id); fn() }
  return { connection, timers, tick }
}
const entry = (score) => ({ path: 'games/a', value: JSON.stringify({ score }) })

test('a confirmed score is published immediately without waiting for a slow poll, and that older poll cannot undo it', async () => {
  let reads = 0, release
  const views = []
  const { connection, tick, timers } = liveTransport(async (url) => {
    if (String(url).endsWith('/interclasse_commit_documents')) return Response.json({ etag: '1' })
    if (++reads === 1) return Response.json({ etag: '0', value: { a: entry(0) } })
    return new Promise((resolve) => { release = resolve })
  })
  const stop = connection.listen((state) => views.push(JSON.parse(state.a.value).score), assert.fail)
  try {
    await flush()
    const snapshot = await connection.beginTransaction()
    assert.equal(snapshot.complete, true)
    tick(); await flush()
    let confirmed = false
    const write = connection.commitChanges('0', [{ key: 'a', ...entry(3) }]).then(() => { confirmed = true })
    await flush()
    assert.equal(confirmed, true, 'a saved point must not wait for another read to finish')
    assert.deepEqual(views, [0, 3])
    assert.equal(snapshot.value.a.value, entry(0).value, 'the transaction snapshot is immutable')
    release(Response.json({ etag: '0', incremental: true, value: { a: entry(0) }, deleted: [] }))
    await write; await flush()
    assert.deepEqual(views, [0, 3], 'an old network response must not roll back the saved score')
    assert.equal(reads, 2, 'the commit must not add a refresh request')
  } finally { release?.(Response.json({ etag: '0', value: {} })); stop() }
  assert.equal(timers.size, 0)
})

test('a denied write never publishes a point and disconnecting discards the transaction cache', async () => {
  let reads = 0
  const views = []
  const { connection } = liveTransport(async (url) => {
    if (String(url).endsWith('/interclasse_commit_documents')) return Response.json({ message: 'denied' }, { status: 403 })
    reads++
    return Response.json({ etag: '0', value: reads === 1 ? { a: entry(0) } : {} })
  })
  const stop = connection.listen((state) => views.push(state), assert.fail)
  await flush()
  try {
    await assert.rejects(connection.commitChanges('0', [{ key: 'a', ...entry(3) }]), { code: 'permission-denied' })
    assert.equal(views.length, 1)
    assert.equal((await connection.beginTransaction()).value.a.value, entry(0).value)
  } finally { stop() }
  const released = await connection.beginTransaction()
  assert.equal(released.complete, undefined)
  assert.deepEqual(released.value, {})
  assert.equal(reads, 2)
})

test('a newer poll wins over an older commit acknowledgement', async () => {
  let reads = 0, acknowledge
  const views = []
  const { connection, tick } = liveTransport(async (url) => {
    if (String(url).endsWith('/interclasse_commit_documents')) return new Promise((resolve) => { acknowledge = resolve })
    return Response.json(++reads === 1 ? { etag: '0', value: { a: entry(0) } } : { etag: '2', incremental: true, value: { a: entry(9) } })
  })
  const stop = connection.listen((state) => views.push(JSON.parse(state.a.value).score), assert.fail)
  try {
    await flush()
    const write = connection.commitChanges('0', [{ key: 'a', ...entry(3) }])
    await flush()
    tick(); await flush()
    acknowledge(Response.json({ etag: '1' })); await write
    assert.deepEqual(views, [0, 9])
    assert.equal((await connection.beginTransaction()).etag, '2')
  } finally { acknowledge?.(Response.json({ etag: '1' })); stop() }
})

test('reconciling a revision gap preserves other operators changes and confirmed deletions', async () => {
  let reads = 0, commits = 0
  const views = []
  const { connection, timers, tick } = liveTransport(async (url, options) => {
    if (String(url).endsWith('/interclasse_commit_documents')) return Response.json({ etag: String(++commits + 1) })
    const body = JSON.parse(options.body)
    if (++reads === 1) return Response.json({ etag: '0', value: { a: entry(0), removed: { path: 'games/removed', value: '{}' } } })
    if (reads === 2) return Response.json({ etag: '1', value: {} })
    assert.equal(body.p_since, '0', 'the feed must not skip the unseen revision')
    return Response.json({ etag: '2', incremental: true, value: { a: entry(3), b: { path: 'games/b', value: '{}' } }, deleted: ['removed'] })
  })
  const stop = connection.listen((state) => views.push(state), assert.fail)
  try {
    await flush()
    assert.equal((await connection.beginTransaction(true)).etag, '1')
    await connection.commitChanges('1', [{ key: 'a', ...entry(3) }])
    assert.equal([...timers.values()][0].delay, 0)
    tick(); await flush()
    assert.equal(views.at(-1).a.value, entry(3).value)
    assert(views.at(-1).b)
    assert.equal(views.at(-1).removed, undefined)
    await connection.commitChanges('2', [{ key: 'a', deleted: true }])
    assert.equal(views.at(-1).a, undefined)
    assert(views.at(-1).b)
    assert.equal((await connection.beginTransaction()).etag, '3')
  } finally { stop() }
})
