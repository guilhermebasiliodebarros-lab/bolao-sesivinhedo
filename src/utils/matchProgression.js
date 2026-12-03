import { getMatchOutcome } from './match.js'
import { predictionsLockedByMatch } from './predictionAvailability.js'
import { getGameShift } from './schoolShifts.js'
import { hasFinalScore } from './scoring.js'
import { getSportProfile } from './sportRules.js'
import { sourceParticipant } from './thirdPlace.js'

export function calculateGroupStandings(games) {
  const standings = new Map()

  const ensureTeam = (teamName) => {
    if (!standings.has(teamName)) {
      standings.set(teamName, {
        nome: teamName, pontos: 0, jogos: 0, vitorias: 0, empates: 0,
        derrotas: 0, golsPro: 0, golsContra: 0, saldo: 0,
      })
    }
    return standings.get(teamName)
  }

  for (const game of games) {
    const teamA = ensureTeam(game.timeA)
    const teamB = ensureTeam(game.timeB)
    const outcome = getMatchOutcome(game)
    if (!outcome) continue

    teamA.jogos += 1
    teamB.jogos += 1
    if (hasFinalScore(game)) {
      teamA.golsPro += game.placarA
      teamB.golsPro += game.placarB
      teamA.golsContra += game.placarB
      teamB.golsContra += game.placarA
    }

    const { winPoints, lossPoints, drawPoints } = getSportProfile(game)
    if (outcome === 'draw') {
      teamA.pontos += drawPoints
      teamB.pontos += drawPoints
      teamA.empates += 1
      teamB.empates += 1
    } else {
      const winner = outcome === 'A' ? teamA : teamB
      const loser = outcome === 'A' ? teamB : teamA
      winner.pontos += winPoints
      loser.pontos += lossPoints
      winner.vitorias += 1
      loser.derrotas += 1
    }

    teamA.saldo = teamA.golsPro - teamA.golsContra
    teamB.saldo = teamB.golsPro - teamB.golsContra
  }

  return [...standings.values()].sort((a, b) => b.pontos - a.pontos || b.vitorias - a.vitorias
    || b.saldo - a.saldo || b.golsPro - a.golsPro || a.nome.localeCompare(b.nome, 'pt-BR'))
}

export function hasGroupProgression(game) {
  return game.stageType === 'group' && Boolean(game.tournamentId && game.groupName)
}

function groupSeed(game, side, source) {
  if (!hasGroupProgression(source) || game.stageType === 'group') return null
  const label = game[`qualifierSeed${side}`] || game[`seedLabel${side}`] || ''
  const match = label.match(/^(\d+)\s*[oº°]\s+(.+)$/i)
  const group = game[`qualifierGroup${side}`] || match?.[2]
  return group === source.groupName && Number(match?.[1]) > 0 ? { label, position: Number(match[1]), group } : null
}

export function planMatchProgression(source, games, { reopening = false } = {}) {
  const shift = getGameShift(source)
  const competition = games.filter((game) => game.id !== source.id
    && game.sportId === source.sportId && (game.tournamentId || '') === (source.tournamentId || '')
    && getGameShift(game) === shift)
  const directSlots = [], groupSlots = []
  for (const game of competition) for (const side of ['A', 'B']) {
    const sourceId = game[`sourceGameId${side}`]
    if (sourceId === source.id || (!sourceId && game.id === source.nextGameId && side === source.nextGameSlot)) {
      const outcome = game[`sourceOutcome${side}`] === 'loser' ? 'loser' : 'winner'
      directSlots.push({ game, side, outcome })
    } else if (!sourceId) {
      const seed = groupSeed(game, side, source)
      if (seed) groupSlots.push({ game, side, seed })
    }
  }

  // Keep linked slots together once a match uses them, so a team cannot advance twice.
  const directLocked = directSlots.some(({ game }) => predictionsLockedByMatch(game))
  const groupLocked = groupSlots.some(({ game }) => predictionsLockedByMatch(game))
  const changes = []
  const setSlot = ({ game, side, seed }, participant, placeholder, reason) => {
    const fields = {
      [`time${side}`]: participant?.name || 'A definir',
      [`teamId${side}`]: participant?.teamId || '',
      [`turma${side}`]: participant?.turma || '',
      [`seedLabel${side}`]: participant ? '' : placeholder,
    }
    if (seed) {
      fields[`qualifierGroup${side}`] = seed.group
      fields[`qualifierSeed${side}`] = seed.label
    }
    if (!game.deletionPending && Object.entries(fields).some(([key, value]) => (game[key] || '') !== value)) {
      changes.push({ game, side, fields, reason })
    }
  }

  if (!directLocked) for (const slot of directSlots) {
    const loser = slot.outcome === 'loser'
    const reason = loser ? 'Perdedor da partida' : 'Vencedor da partida'
    const placeholder = slot.game[`seedLabel${slot.side}`] || (loser ? 'Perdedor da semifinal' : 'Vencedor da partida anterior')
    setSlot(slot, reopening ? null : sourceParticipant(source, slot.outcome), placeholder, reason)
  }

  if (groupSlots.length && !groupLocked) {
    const groupGames = [...competition.filter((game) => game.stageType === 'group' && game.groupName === source.groupName), source]
    if (reopening || groupGames.every((game) => !game.deletionPending && getMatchOutcome(game))) {
      const standings = reopening ? [] : calculateGroupStandings(groupGames)
      for (const slot of groupSlots) {
        const team = standings[slot.seed.position - 1]
        if (!team && !reopening) continue
        const appearance = team && groupGames.find((game) => game.timeA === team.nome || game.timeB === team.nome)
        const side = appearance?.timeA === team?.nome ? 'A' : 'B'
        const participant = team && { name: team.nome, teamId: appearance?.[`teamId${side}`], turma: appearance?.[`turma${side}`] }
        setSlot(slot, participant, slot.seed.label, slot.seed.label)
      }
    }
  }

  return { changes, preservesBracket: directLocked || groupLocked }
}
