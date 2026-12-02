import { QUOTA_RETRY_DELAY_MS } from '../utils/firebaseErrors.js'

const failure = (code, message) => Object.assign(new Error(message), { code })
export function createSupabaseTransport({ url, publishableKey, getToken, request = globalThis.fetch, environment = {} }) {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) || !publishableKey.startsWith('sb_publishable_')) throw new Error('Configure o endereço e a chave publicável do Supabase.')
  const later = environment.setTimeout || globalThis.setTimeout
  const cancel = environment.clearTimeout || globalThis.clearTimeout
  const visible = () => environment.visible?.() ?? !globalThis.document?.hidden
  const online = () => environment.online?.() ?? globalThis.navigator?.onLine !== false
  const watchers = new Set()
  const pendingReads = new Map()
  let state, revision, timer, pending, generation = 0, refreshAfterPoll = false, failures = 0

  async function sendRpc(name, token, body) {
    let response
    try {
      response = await request(new URL(`/rest/v1/rpc/${name}`, url), {
        method: 'POST', headers: { apikey: publishableKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body, signal: AbortSignal.timeout(20000), cache: 'no-store',
      })
    } catch { throw failure('unavailable', 'Não foi possível confirmar a operação no servidor. Confira a conexão e o placar antes de tentar novamente.') }
    if (!response.ok) {
      const code = [401, 403].includes(response.status) ? 'permission-denied' : response.status === 429 ? 'resource-exhausted' : 'unavailable'
      throw failure(code, code === 'permission-denied' ? 'Acesso ao banco permitido somente à conta Suporte. Saia e entre novamente para atualizar o login.' : 'O Supabase não concluiu a operação. Confira o placar e tente novamente.')
    }
    return response.json()
  }

  async function rpc(name, parameters) {
    const token = await getToken()
    if (!token) throw failure('permission-denied', 'Entre com a conta Suporte para acessar os jogos.')
    const body = JSON.stringify(parameters)
    if (name !== 'interclasse_read_documents') return sendRpc(name, token, body)

    const key = `${token}\n${body}`
    if (!pendingReads.has(key)) pendingReads.set(key, sendRpc(name, token, body).finally(() => pendingReads.delete(key)))
    return pendingReads.get(key)
  }

  const read = (parameters = {}) => rpc('interclasse_read_documents', { p_keys: null, p_prefix: null, p_since: null, p_expected: null, ...parameters })
  function schedule(delay = 2000) {
    cancel(timer)
    if (watchers.size) timer = later(() => { void poll() }, delay)
  }
  function refresh() {
    if (pending) refreshAfterPoll = true
    else schedule(0)
  }
  async function poll() {
    if (pending) return pending
    if (!watchers.size || !visible() || !online()) { schedule(); return }
    pending = (async () => {
      const token = generation
      let delay = 2000
      try {
        const next = await read({ p_since: revision ?? null })
        if (token !== generation || !watchers.size) return
        failures = 0
        if (revision == null || BigInt(next.etag) >= BigInt(revision)) {
          const changed = revision !== next.etag || state === undefined
          if (changed) {
            state = next.incremental ? { ...state, ...next.value } : { ...next.value }
            for (const key of next.deleted || []) delete state[key]
            revision = next.etag
            watchers.forEach((watcher) => watcher.next(state))
          } else watchers.forEach((watcher) => watcher.confirmed?.())
        }
      } catch (error) {
        if (token !== generation || !watchers.size) return
        if (error.code === 'resource-exhausted') delay = QUOTA_RETRY_DELAY_MS
        else delay = Math.min(30000, 2000 * 2 ** Math.min(failures++, 4))
        watchers.forEach((watcher) => watcher.failed?.(error))
      } finally {
        pending = undefined
        schedule(refreshAfterPoll ? 0 : delay)
        refreshAfterPoll = false
      }
    })()
    return pending
  }

  return {
    incrementalTransactions: true,
    refresh,
    async beginTransaction(fresh = false) {
      // The live feed is a complete, server-confirmed snapshot. The commit's
      // revision check still rejects it if another operator has changed anything.
      if (!fresh && watchers.size && state !== undefined && revision != null) return { etag: revision, value: { ...state }, complete: true }
      const next = await read({ p_keys: [] })
      return { etag: next.etag, value: next.value }
    },
    async request(path = '', options = {}, filters = {}) {
      const key = path ? path.slice(1) : null
      const next = await read({ p_keys: key ? [key] : options.headers?.['X-Firebase-ETag'] ? [] : null, p_prefix: filters.startAt || null })
      return { etag: next.etag, value: key ? next.value[key] : next.value }
    },
    async transactionDocuments(keys, expected) {
      const result = await read({ p_keys: keys, p_expected: expected })
      if (result.conflict) throw failure('snapshot-changed', 'A partida mudou durante a operação.')
      return result.value
    },
    async commitChanges(expected, changes) {
      const result = await rpc('interclasse_commit_documents', { p_expected: expected, p_changes: changes })
      if (!result.conflict && watchers.size && state !== undefined) {
        if (revision === expected && BigInt(result.etag) === BigInt(expected) + 1n) {
          // Publish only after the server acknowledges the atomic write. A slow
          // poll from before this commit cannot replace this newer revision.
          state = { ...state }
          for (const change of changes) {
            if (change.deleted) delete state[change.key]
            else state[change.key] = { path: change.path, value: change.value }
          }
          revision = result.etag
          watchers.forEach((watcher) => watcher.next(state))
        } else if (BigInt(revision) < BigInt(result.etag)) {
          // Do not skip other operators' changes when this feed has a gap.
          // Reconcile in the background; a confirmed write never waits on polling.
          refresh()
        }
      }
      if (result.conflict && watchers.size) refresh()
      return result
    },
    listen(next, failed, confirmed) {
      const watcher = { next, failed, confirmed }
      watchers.add(watcher)
      if (state !== undefined) next(state, { fromCache: true })
      if (watchers.size === 1) void poll()
      return () => {
        watchers.delete(watcher)
        if (!watchers.size) { generation++; cancel(timer); state = undefined; revision = undefined; refreshAfterPoll = false; failures = 0 }
      }
    },
  }
}
