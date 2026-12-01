import { supabasePublishableKey, supabaseUrl, usesSupabase } from '../config/database.js'
import { decodeDocument } from '../utils/realtimeDocuments.js'
import { normalizeGame, normalizeSport, normalizeTeam } from './bolaoService.js'

async function requestConsultation(name, body, { signal, idToken, accessMessage }) {
  if (!usesSupabase) throw new Error('A consulta das equipes está disponível no ambiente oficial.')

  const headers = { apikey: supabasePublishableKey, 'Content-Type': 'application/json' }
  if (idToken) headers.Authorization = `Bearer ${idToken}`
  const response = await fetch(new URL(`/rest/v1/rpc/${name}`, supabaseUrl), {
    method: 'POST', headers, body: JSON.stringify(body), cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  })
  if ([401, 403].includes(response.status)) throw Object.assign(new Error(accessMessage), { code: 'permission-denied' })
  if (!response.ok) throw new Error('Não foi possível carregar a consulta agora. Tente novamente em instantes.')
  return response.json()
}

export async function getTeamConsultationToken(user, signal) {
  const session = await user.getIdTokenResult()
  const idToken = session.claims.role === 'authenticated' ? session.token : await user.getIdToken(true)
  return requestConsultation('interclasse_consultation_link', {}, {
    signal, idToken, accessMessage: 'Entre com a conta Suporte para obter o link de consulta.',
  })
}

export async function readTeamConsultation(token, revision, signal) {
  const result = await requestConsultation('interclasse_read_consultation', { p_token: token, p_since: revision }, {
    signal, accessMessage: 'Este link de consulta está inválido. Peça o link atualizado à organização.',
  })
  if (!result.data) return result
  const normalize = (items, callback) => items.map(({ id, ...item }) => callback(id, decodeDocument(JSON.stringify(item))))
  return {
    revision: result.revision,
    data: {
      games: normalize(result.data.games, normalizeGame),
      sports: normalize(result.data.sports, normalizeSport).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
      teams: normalize(result.data.teams, normalizeTeam),
    },
  }
}
