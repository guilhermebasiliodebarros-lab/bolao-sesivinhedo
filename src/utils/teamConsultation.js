export const TEAM_CONSULTATION_VIEW = 'consulta'

export const TEAM_CONSULTATION_SECTIONS = [
  { id: 'calendario', label: 'Calendário' },
  { id: 'classificacoes', label: 'Classificações' },
  { id: 'regulamentos', label: 'Regulamentos' },
  { id: 'estatisticas', label: 'Estatísticas' },
]

export function teamConsultationRoute(hash) {
  const [view, access = '', section, ...rest] = hash.replace(/^#/, '').split('/')
  if (view !== TEAM_CONSULTATION_VIEW) return null
  const token = !rest.length && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(access) ? access : ''
  return { token, section: TEAM_CONSULTATION_SECTIONS.some((item) => item.id === section) ? section : 'calendario' }
}

export function teamConsultationHash(token, section = 'calendario') {
  return `#${TEAM_CONSULTATION_VIEW}/${token}${section === 'calendario' ? '' : `/${section}`}`
}
