import { getMatchState, MATCH_STATE } from './match.js'
import { matchStartSummary } from './matchStart.js'
import { eventDate } from './tvSchedule.js'
import { matchClockValue } from './matchClock.js'

export const PENDING_CATEGORIES = [
  { id: 'results', label: 'Resultados a conferir' },
  { id: 'late', label: 'Início atrasado' },
  { id: 'postponed', label: 'Adiados' },
  { id: 'ready', label: 'Prontas para iniciar' },
  { id: 'prepare', label: 'Conferência pendente' },
  { id: 'teams', label: 'Equipes a definir' },
]

// One entry per game. Time alerts never imply a result or change the match state.
export function buildPendingMatches(games, teams = [], now = new Date(), conflictGames = games) {
  const currentTime = now.getTime()
  const liveGames = conflictGames.filter((game) => getMatchState(game) === MATCH_STATE.LIVE)
  return games.flatMap((game) => {
    const state = getMatchState(game)
    if ([MATCH_STATE.CANCELLED, MATCH_STATE.FINISHED].includes(state)) return []
    const scheduledAt = eventDate(game.dataHora).getTime()
    const startedAt = eventDate(game.startedAt || game.dataHora).getTime()
    const expectedEnd = startedAt + (Number(game.durationMinutes) || 30) * 60000
    const entry = { game, ready: false, conflicts: [], scheduledAt }
    if (state === MATCH_STATE.POSTPONED) return [{ ...entry, category: 'postponed', reasons: [game.conditionReason || 'Defina a nova programação da partida.'], action: 'reschedule' }]
    if (state === MATCH_STATE.LIVE) {
      return (game.clock ? matchClockValue(game, now).exceeded : expectedEnd <= currentTime) ? [{ ...entry, category: 'results', reasons: ['A duração prevista foi atingida. Confira se o jogo continua ou se o resultado já pode ser lançado.'], action: 'score' }] : []
    }
    if (game.startedAt) return [{ ...entry, category: 'results', reasons: ['Esta partida já teve início e ainda não tem resultado final.'], action: 'score' }]
    const { prepared: ready, messages: reasons, checks, conflicts } = matchStartSummary(game, { games: liveGames, teams })
    const teamCheck = checks.find((item) => item.id === 'teams')
    if (!teamCheck.done) return [{ ...entry, category: 'teams', reasons: [...teamCheck.messages, 'Confira os resultados das etapas anteriores ou edite as equipes em Jogos.'], action: 'none' }]
    const action = reasons.length ? 'prepare' : 'start'
    if (scheduledAt <= currentTime) return [{ ...entry, ready, conflicts, category: 'late', reasons: ['O horário previsto do jogo já passou.', ...reasons], action }]
    return [{ ...entry, ready, conflicts, category: ready ? 'ready' : 'prepare', reasons: reasons.length ? reasons : ['Conferência salva. Aguardando autorização para iniciar.'], action }]
  }).sort((a, b) => PENDING_CATEGORIES.findIndex((category) => category.id === a.category) - PENDING_CATEGORIES.findIndex((category) => category.id === b.category)
    || (Number.isFinite(a.scheduledAt) ? a.scheduledAt : Infinity) - (Number.isFinite(b.scheduledAt) ? b.scheduledAt : Infinity)
    || String(a.game.id).localeCompare(String(b.game.id)))
}
