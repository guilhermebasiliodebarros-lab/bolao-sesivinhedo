import { getMatchCondition, getMatchState, MATCH_STATE } from './match.js'
import { eventDate } from './tvSchedule.js'

export function predictionsLockedByMatch(game) {
  return game?.predictionsLocked === true || Boolean(game?.startedAt)
    || [MATCH_STATE.LIVE, MATCH_STATE.FINISHED].includes(game?.liveStatus)
    || getMatchState(game) === MATCH_STATE.FINISHED
}

export function canEditPrediction(game) {
  return ['aberto', 'open'].includes(game?.status) && !game.deletionPending
    && getMatchCondition(game) === 'normal' && !predictionsLockedByMatch(game)
    && Number.isFinite(eventDate(game.dataHora || game.dateTime).getTime())
}
