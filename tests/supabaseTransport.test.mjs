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
