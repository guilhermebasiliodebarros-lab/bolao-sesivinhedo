import { getMatchState, MATCH_STATE } from './match.js'
import { attendanceTeamKey, currentAttendance, hasConfirmedTeams } from './attendance.js'
import { normalizeFilterText } from './game.js'
import { VEST_COLORS } from './sportRules.js'
import { matchVenueLabel, venuesOverlap, venueKey } from './matchVenue.js'
import { suspendedPlayers } from './discipline.js'

const key = (value) => normalizeFilterText(value).trim()
const sides = ['A', 'B']
const teamName = (game, side) => game[`time${side}`] || side
const check = (id, messages) => ({ id, done: messages.length === 0, messages })
const stateMessages = {
  [MATCH_STATE.LIVE]: 'Esta partida já está ao vivo.',
  [MATCH_STATE.FINISHED]: 'O resultado desta partida já foi registrado.',
  [MATCH_STATE.POSTPONED]: 'Reagende a partida antes de iniciar.',
  [MATCH_STATE.CANCELLED]: 'Reagende a partida cancelada antes de iniciar.',
}

export const usesMatchVests = (game) => /fut|hand|basquet|volei|volley|queimada/.test(key(game.esporteNome))
function startConflicts(candidate, games) {
  return games.filter((game) => game.id !== candidate.id).flatMap((game) => {
    const reasons = []
    if (venuesOverlap(candidate, game)) reasons.push('Área ocupada')
    if ([game.teamIdA, game.teamIdB].some((id) => id && [candidate.teamIdA, candidate.teamIdB].includes(id)) || (game.sportId === candidate.sportId && [game.timeA, game.timeB].some((name) => name && [candidate.timeA, candidate.timeB].map(key).includes(key(name))))) reasons.push('Equipe em outra partida')
    return reasons.length ? [{ game, reasons }] : []
  })
}
export function liveStartConflicts(candidate, games = []) {
  return startConflicts(candidate, games.filter((game) => getMatchState(game) === MATCH_STATE.LIVE))
}
export function liveStartConflictMessage({ game, reasons }) {
  const venue = matchVenueLabel(game)
  return `${reasons.join(' · ')}. ${game.timeA} × ${game.timeB} está ao vivo${venue ? ` em ${venue}` : ''}.`
}
export function simultaneousStartMessages(candidate, selection) {
  return startConflicts(candidate, selection).map(({ game, reasons }) => {
    const conflict = reasons.length > 1 ? 'usam a mesma área e têm uma equipe em comum' : reasons.includes('Área ocupada') ? 'usam a mesma área' : 'têm uma equipe em comum'
    return `${candidate.timeA} × ${candidate.timeB} e ${game.timeA} × ${game.timeB} ${conflict}. Selecione uma delas para iniciar.`
  })
}

function vestMessages(game) {
  if (!usesMatchVests(game)) return []
  const missing = sides.filter((side) => !VEST_COLORS.includes(game[`vest${side}`]))
  if (missing.length === 2) return ['Escolha a cor do colete das duas equipes.']
  if (missing.length === 1) return [`Escolha a cor do colete da equipe ${teamName(game, missing[0])}.`]
  return game.vestA === game.vestB ? ['Use coletes de cores diferentes para as duas equipes.'] : []
}

export function matchStartChecklist(game, { games = [], attendance = null, discipline = {}, selection = [] } = {}) {
  const conflicts = liveStartConflicts(game, games)
  const stateMessage = game.deletionPending ? 'Aguarde a conclusão da exclusão da partida.' : stateMessages[getMatchState(game)]
  const undefinedTeams = sides.filter((side) => !game[`time${side}`] || game[`seedLabel${side}`])
  const teamMessages = undefinedTeams.length === 2 ? ['Defina as duas equipes da partida.']
    : undefinedTeams.length === 1 ? [`Defina a equipe ${undefinedTeams[0]} da partida.`]
      : key(game.timeA) === key(game.timeB) ? ['Defina duas equipes diferentes.'] : []
  const summary = currentAttendance(game, game.attendanceSummary)
  const missingPresence = sides.filter((side) => summary?.[`team${side}`] !== 'present')
  const presenceMessages = missingPresence.length === 2 ? ['Confirme a presença das duas equipes.']
    : missingPresence.map((side) => `Confirme a presença da equipe ${teamName(game, side)}.`)
  const playerMessages = sides.flatMap((side) => {
    const players = attendance?.[side]?.players || []
    if (!players.length) return []
    const team = teamName(game, side)
    if (players.some((player) => !['present', 'absent'].includes(player.status))) return [`Confira a presença dos jogadores da equipe ${team}.`]
    return players.some((player) => player.status === 'present') ? [] : [`Marque pelo menos um jogador presente na equipe ${team}.`]
  })
  const disciplineMessages = sides.flatMap((side) => {
    const suspended = suspendedPlayers(discipline[side], game)
    return attendance?.[side]?.players?.some((player) => player.status === 'present' && suspended.has(player.id))
      ? [`Revise a equipe ${teamName(game, side)}. Há atleta suspenso marcado como presente.`] : []
  })

  return [
    check('state', stateMessage ? [stateMessage] : []),
    check('teams', teamMessages),
    check('venue', String(game.venue || '').trim() ? [] : ['Informe a quadra ou outro local da partida.']),
    check('presence', presenceMessages),
    check('players', playerMessages),
    check('vests', vestMessages(game)),
    check('discipline', disciplineMessages),
    { ...check('conflicts', [...conflicts.map(liveStartConflictMessage), ...simultaneousStartMessages(game, selection)]), conflicts },
  ]
}

export const matchStartMessages = (checks) => checks.flatMap((item) => item.messages)

export function matchStartSummary(game, { games = [], teams = [] } = {}) {
  const checks = matchStartChecklist(game, { games })
  const prepared = isMatchPrepared(game, teams)
  const messages = matchStartMessages(checks)
  if (!prepared && getMatchState(game) === MATCH_STATE.SCHEDULED && !game.deletionPending) {
    messages.push(game.preparation ? 'Revise e salve a conferência da partida novamente.' : 'Salve a conferência da partida.')
  }
  return { prepared, messages, checks, conflicts: checks.find((item) => item.id === 'conflicts').conflicts }
}

export const preparationKey = (game) => JSON.stringify([attendanceTeamKey(game), String(game.dataHora?.toMillis?.() ?? game.dataHora ?? ''), venueKey(game.venue), venueKey(game.venueArea), game.vestA || '', game.vestB || ''])
export function isMatchPrepared(game, teams = []) {
  if (getMatchState(game) !== MATCH_STATE.SCHEDULED || !hasConfirmedTeams(game) || game.preparation?.key !== preparationKey(game)) return false
  return ['A', 'B'].every((side) => {
    const team = teams.find((item) => item.id === game[`teamId${side}`] || (item.sportId === game.sportId && item.nome === game[`time${side}`]))
    return !team || game.preparation[`playerCount${side}`] === Number(team.playerCount || 0)
  })
}
