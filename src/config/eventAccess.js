// Ao reabrir o evento, desative este modo também nas regras do Firestore.
export const SUPPORT_ONLY_MODE = true
export const SUPPORT_EMAIL = 'suporte@bolao-sesivinhedo.local'
export const EVENT_PAUSED_MESSAGE = 'O bolão e os cadastros estão temporariamente suspensos. Acesso à operação exclusivo da conta Suporte.'

export function isSupportAccount(user) {
  return String(user?.email || '').trim().toLowerCase() === SUPPORT_EMAIL
}

export function supportProfile(user) {
  return { uid: user.uid, nome: 'Suporte', email: user.email, role: 'master', participaRanking: false }
}

export const SUPPORT_VIEWS = ['admin', 'calendario', 'regulamentos', 'estatisticas', 'tv', 'placar', 'tv-ensaio']
