export const FIRESTORE_QUOTA_MESSAGE = 'O Firebase atingiu a cota de uso. As gravações e atualizações estão indisponíveis até a cota ser liberada.'
export const QUOTA_RETRY_DELAY_MS = 15 * 60 * 1000

export function isQuotaExceeded(error) {
  const code = String(error?.code || '').replace('firestore/', '').toLowerCase()
  return code === 'resource-exhausted' || code === '429'
    || /quota exceeded|quota.*exhausted/i.test(String(error?.message || ''))
}
