import * as firestore from 'firebase/firestore'
import { getAuth } from 'firebase/auth'
import { connectDatabaseEmulator, getDatabase, onValue, ref } from 'firebase/database'
import { realtimeDatabaseUrl, usesDatabaseEmulator, usesSupabase, supabaseUrl, supabasePublishableKey } from '../config/database.js'
import { createSupabaseTransport } from './supabaseTransport.js'
import { decodeDocument, documentKey, encodeDocument, mergeDocument, serverTimeMarker, updateDocument } from '../utils/realtimeDocuments.js'

const transports = new WeakMap()
const metadata = { fromCache: false, hasPendingWrites: false }
const decode = (value) => decodeDocument(value, (millis) => firestore.Timestamp.fromMillis(millis))
const errorWithCode = (code, message) => Object.assign(new Error(message), { code })

function transport(database) {
  let current = transports.get(database)
  if (current) return current
  const app = database.app
  if (usesSupabase) {
    const auth = getAuth(app)
    current = createSupabaseTransport({ url: supabaseUrl, publishableKey: supabasePublishableKey, getToken: async () => {
      if (!auth.currentUser) return null
      const token = await auth.currentUser.getIdTokenResult()
      return token.claims.role === 'authenticated' ? token.token : auth.currentUser.getIdToken(true)
    } })
    transports.set(database, current)
    return current
  }
  const namespace = `${app.options.projectId}-default-rtdb`
  const origin = usesDatabaseEmulator ? 'http://127.0.0.1:9009' : realtimeDatabaseUrl
  if (!origin || (!usesDatabaseEmulator && !origin.startsWith('https://'))) throw new Error('Configure o endereço seguro do banco de dados.')
  const native = getDatabase(app, usesDatabaseEmulator ? `https://${namespace}.firebaseio.com` : origin)
  if (usesDatabaseEmulator) connectDatabaseEmulator(native, '127.0.0.1', 9009)
  const auth = getAuth(app)
  current = {
    native,
    async request(path = '', options = {}, filters = {}) {
      if (!auth.currentUser) throw errorWithCode('permission-denied', 'Entre com a conta Suporte para acessar os jogos.')
      const token = await auth.currentUser.getIdToken()
      const url = new URL(`/event/documents${path}.json`, origin)
      url.searchParams.set('auth', token)
      if (usesDatabaseEmulator) url.searchParams.set('ns', namespace)
      for (const [key, value] of Object.entries(filters)) url.searchParams.set(key, JSON.stringify(value))
      let response
      try {
        response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...options.headers }, signal: AbortSignal.timeout(20000), cache: 'no-store' })
      } catch {
        throw errorWithCode('unavailable', 'Não foi possível confirmar a gravação no servidor. Confira a conexão e o placar antes de tentar novamente.')
      }
      if (response.status === 412) return { conflict: true }
      if (!response.ok) {
        const code = [401, 403].includes(response.status) ? 'permission-denied' : response.status === 429 ? 'resource-exhausted' : 'unavailable'
        throw errorWithCode(code, code === 'permission-denied' ? 'Acesso ao banco permitido somente à conta Suporte.' : 'O banco não concluiu a operação. Confira o placar e tente novamente.')
      }
      return { value: await response.json(), etag: response.headers.get('etag') }
    },
  }
  transports.set(database, current)
  return current
}

function reference(database, path, type) {
  return { firestore: database, path, type, id: path.split('/').at(-1) }
}

function targetPath(parent, parts) {
  return [parent.path, ...parts].filter(Boolean).join('/')
}

export function collection(parent, ...parts) {
  return reference(parent.firestore || parent, targetPath(parent, parts), 'collection')
}

export function doc(parent, ...parts) {
  const path = targetPath(parent, parts.length ? parts : [crypto.randomUUID().replaceAll('-', '').slice(0, 20)])
  return reference(parent.firestore || parent, path, 'document')
}

export const where = (field, operator, value) => ({ kind: 'where', field, operator, value })
export const orderBy = (field, direction = 'asc') => ({ kind: 'order', field, direction })
export const limit = (count) => ({ kind: 'limit', count })
export const query = (source, ...constraints) => ({ ...source, type: 'query', constraints: [...(source.constraints || []), ...constraints] })
export const refEqual = (a, b) => a.firestore === b.firestore && a.path === b.path
export const queryEqual = (a, b) => refEqual(a, b) && encodeDocument(a.constraints || []) === encodeDocument(b.constraints || [])
export const serverTimestamp = () => ({ [serverTimeMarker]: true })

function documentSnapshot(target, entry) {
  return { id: target.id, ref: target, metadata, exists: () => Boolean(entry), data: () => entry ? decode(entry.value) : undefined }
}

const fieldValue = (data, path) => path.split('.').reduce((value, key) => value?.[key], data)
const comparable = (value) => typeof value?.toMillis === 'function' ? value.toMillis() : value
function matches(value, rule) {
  const left = comparable(value), right = comparable(rule.value)
  switch (rule.operator) {
    case '==': return left === right
    case '!=': return left !== undefined && left !== right
    case '>': return left > right
    case '>=': return left >= right
    case '<': return left < right
    case '<=': return left <= right
    case 'in': return rule.value.includes(left)
    case 'array-contains': return Array.isArray(value) && value.includes(rule.value)
    default: throw new Error(`Filtro de banco não implementado: ${rule.operator}`)
  }
}

function snapshotFor(target, state) {
  if (target.type === 'document') return documentSnapshot(target, state?.[documentKey(target.path)])
  let docs = Object.values(state || {}).filter((entry) => entry.path.split('/').slice(0, -1).join('/') === target.path).map((entry) => documentSnapshot(reference(target.firestore, entry.path, 'document'), entry))
  for (const rule of target.constraints || []) {
    if (rule.kind === 'where') docs = docs.filter((item) => matches(fieldValue(item.data(), rule.field), rule))
  }
  const orders = (target.constraints || []).filter((rule) => rule.kind === 'order')
  if (orders.length) {
    docs = docs.filter((item) => orders.every((rule) => fieldValue(item.data(), rule.field) !== undefined))
    docs.sort((a, b) => {
      for (const rule of orders) {
        const left = comparable(fieldValue(a.data(), rule.field)), right = comparable(fieldValue(b.data(), rule.field))
        const difference = left < right ? -1 : left > right ? 1 : 0
        if (difference) return rule.direction === 'desc' ? -difference : difference
      }
      return a.id.localeCompare(b.id)
    })
  } else docs.sort((a, b) => a.id.localeCompare(b.id))
  const maximum = target.constraints?.find((rule) => rule.kind === 'limit')
  if (maximum) docs = docs.slice(0, maximum.count)
  return { docs, metadata, size: docs.length, empty: !docs.length, forEach: (fn) => docs.forEach(fn) }
}

export async function getDoc(target) {
  const { value } = await transport(target.firestore).request(`/${documentKey(target.path)}`)
  return documentSnapshot(target, value)
}

export async function getDocs(target) {
  const prefix = documentKey(`${target.path}/`)
  const { value } = await transport(target.firestore).request('', {}, { orderBy: '$key', startAt: prefix, endAt: `${prefix}\uf8ff` })
  return snapshotFor(target, value)
}
export const getDocFromServer = getDoc
export const getDocsFromServer = getDocs
export const getCountFromServer = async (target) => {
  const snapshot = await getDocs(target)
  return { data: () => ({ count: snapshot.size }) }
}

export function onSnapshot(target, options, next, failed) {
  if (typeof options === 'function') { failed = next; next = options; options = undefined }
  let previous, delivered = false
  const connection = transport(target.firestore)
  const deliver = (state, { fromCache = false } = {}) => {
    const snapshot = snapshotFor(target, state)
    const key = target.type === 'document' ? encodeDocument(snapshot.data()) : snapshot.docs.map((item) => `${item.id}:${encodeDocument(item.data())}`).join('|')
    if (fromCache) snapshot.metadata = { ...metadata, fromCache: true }
    if (!delivered || key !== previous) { delivered = true; previous = key; next(snapshot) }
    else if (!fromCache) options?.onServerSync?.()
  }
  if (!connection.listen) return onValue(ref(connection.native, 'event/documents'), (value) => deliver(value.val()), failed)
  const stop = connection.listen(deliver, failed, options?.onServerSync)
  if (options?.refresh) connection.refresh()
  return stop
}

function applyOperations(state, operations, now) {
  const result = { ...state }
  for (const operation of operations) {
    const { target, data, type, options } = operation, key = documentKey(target.path)
    if (type === 'delete') { delete result[key]; continue }
    const previous = result[key] ? decode(result[key].value) : undefined
    if (type === 'update' && !previous) throw errorWithCode('not-found', 'O registro foi removido. Atualize o painel.')
    const value = type === 'update' ? updateDocument(previous, data) : options?.merge ? mergeDocument(previous || {}, data) : data
    result[key] = { path: target.path, value: encodeDocument(value, now) }
  }
  return result
}

// Conditional writes retry against a fresh ETag. An async match operation remains atomic
// across game, attendance and event records, including simultaneous score clicks.
export async function runTransaction(database, action) {
  const connection = transport(database)
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
    const { value, etag, complete } = await (connection.beginTransaction
      ? connection.beginTransaction(attempt > 0)
      : connection.request('', { headers: { 'X-Firebase-ETag': 'true' } }))
    if (!etag) throw new Error('O servidor não confirmou a versão dos dados. Nenhuma gravação foi enviada.')
    const state = { ...value }, operations = [], loaded = new Set(Object.keys(state)), queued = new Set()
    let loading
    const load = async (keys) => {
      const missing = [...new Set(keys)].filter((key) => !loaded.has(key))
      if (complete || !connection.incrementalTransactions || !missing.length) return
      missing.forEach((key) => queued.add(key))
      // Reads requested together (game + event + attendance) share one RPC.
      if (!loading) loading = Promise.resolve().then(async () => {
        const batch = [...queued]
        queued.clear()
        Object.assign(state, await connection.transactionDocuments(batch, etag))
        batch.forEach((key) => loaded.add(key))
      }).finally(() => { loading = undefined })
      await loading
      if (missing.some((key) => !loaded.has(key))) await load(missing)
    }
    const transaction = {
      get: async (target) => { const key = documentKey(target.path); await load([key]); return documentSnapshot(target, state[key]) },
      getFromSnapshot: (target) => complete ? snapshotFor(target, state) : null,
      set: (target, data, options) => { operations.push({ type: 'set', target, data, options }); return transaction },
      update: (target, data) => { operations.push({ type: 'update', target, data }); return transaction },
      delete: (target) => { operations.push({ type: 'delete', target }); return transaction },
    }
    const result = await action(transaction)
    if (!operations.length) return result
    await load(operations.filter((item) => item.type === 'update' || item.options?.merge).map((item) => documentKey(item.target.path)))
    const changed = applyOperations(state, operations, Date.now())
    const changes = [...new Set(operations.map((item) => documentKey(item.target.path)))].map((key) => changed[key] ? { key, ...changed[key] } : { key, deleted: true })
    const committed = connection.commitChanges ? await connection.commitChanges(etag, changes) : await connection.request('', { method: 'PUT', headers: { 'if-match': etag }, body: JSON.stringify(changed) })
    if (!committed.conflict) return result
    } catch (error) { if (error.code !== 'snapshot-changed') throw error }
    await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)))
  }
  throw errorWithCode('aborted', 'Os dados mudaram durante a gravação. Confira o placar e tente novamente.')
}

export const setDoc = (target, data, options) => runTransaction(target.firestore, (transaction) => { transaction.set(target, data, options) })
export const updateDoc = (target, data) => runTransaction(target.firestore, (transaction) => { transaction.update(target, data) })
export const deleteDoc = (target) => runTransaction(target.firestore, (transaction) => { transaction.delete(target) })
export function writeBatch(database) {
  const operations = []
  const batch = {
    set: (...args) => { operations.push(['set', args]); return batch },
    update: (...args) => { operations.push(['update', args]); return batch },
    delete: (...args) => { operations.push(['delete', args]); return batch },
    commit: () => runTransaction(database, (transaction) => { for (const [method, args] of operations) transaction[method](...args) }),
  }
  return batch
}
