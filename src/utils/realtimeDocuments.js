// Strings preserve nulls and empty arrays, which Realtime Database otherwise removes.
export const documentKey = (path) => [...new TextEncoder().encode(path)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
export const timestampMarker = '__interclasseTimestamp'
export const serverTimeMarker = '__interclasseServerTime'

export function encodeDocument(data, now = Date.now()) {
  const visit = (value) => {
    if (value?.[serverTimeMarker] === true) return { [timestampMarker]: now }
    if (value instanceof Date) return { [timestampMarker]: value.getTime() }
    if (typeof value?.toMillis === 'function') return { [timestampMarker]: value.toMillis() }
    if (Array.isArray(value)) return value.map(visit)
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, visit(item)]))
    return value
  }
  return JSON.stringify(visit(data))
}

export function decodeDocument(value, timestamp = (millis) => new Date(millis)) {
  return JSON.parse(value, (_key, item) => item && typeof item === 'object' && Object.hasOwn(item, timestampMarker) ? timestamp(item[timestampMarker]) : item)
}

export function mergeDocument(previous, next) {
  const merged = { ...previous }
  for (const [key, value] of Object.entries(next)) {
    merged[key] = value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date) && typeof value.toMillis !== 'function' && !value[serverTimeMarker]
      ? mergeDocument(previous?.[key] || {}, value) : value
  }
  return merged
}

export function updateDocument(previous, fields) {
  const next = { ...previous }
  for (const [key, value] of Object.entries(fields)) {
    const parts = key.split('.')
    let target = next
    parts.slice(0, -1).forEach((part) => { target[part] = { ...target[part] }; target = target[part] })
    target[parts.at(-1)] = value
  }
  return next
}
