import { useEffect, useState } from 'react'
import { useMatchOperations } from '../context/useMatchOperations.js'
import { clockRevision, formatMatchClock, matchClockValue } from '../utils/matchClock.js'
import { matchPeriod } from '../utils/matchPeriods.js'
import MatchPeriodControl from './MatchPeriodControl.jsx'

export function MatchClockDisplay({ game, now }) {
  const value = matchClockValue(game, now)
  const period = matchPeriod(game, now)
  return <div className={`match-clock${period.exceeded ? ' is-exceeded' : ''}${!value.running ? ' is-paused' : ''}`} aria-label="Cronômetro da partida"><span>{period.label || 'Tempo de jogo'}{!value.running && !period.interval ? ' · pausado' : ''}</span><strong>{formatMatchClock(period.supported ? period.elapsedMs : value.elapsedMs)}<small> / {formatMatchClock(period.supported ? period.durationMs : (Number(game.durationMinutes) || 30) * 60000)}</small></strong>{period.supported && period.number > 1 ? <span>Acumulado: {formatMatchClock(value.elapsedMs)}</span> : null}{period.exceeded ? <span>Duração prevista atingida</span> : null}</div>
}

export default function MatchClockControl({ game, disabled = false, allowReset = false }) {
  const { controlMatchClock } = useMatchOperations()
  const [now, setNow] = useState(() => new Date())
  const [pendingAction, setPendingAction] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 1000); return () => window.clearInterval(timer) }, [])
  const value = matchClockValue(game, now)
  const busy = Boolean(pendingAction)
  const clockDisabled = disabled || busy || game.period?.phase === 'interval'
  const changeClock = async (action) => {
    setPendingAction(action)
    setError('')
    try { await controlMatchClock({ gameId: game.id, action, expectedRevision: clockRevision(game) }) }
    catch (failure) { setError(failure.message) }
    finally { setPendingAction('') }
  }

  return <div className="match-clock-control">
    <MatchClockDisplay game={game} now={now} />
    <div className="match-clock-actions">
      <button type="button" className="btn btn-outline btn-small" disabled={clockDisabled} onClick={() => changeClock(value.running ? 'pause' : 'resume')}>
        {busy && pendingAction !== 'reset' ? 'Atualizando…' : value.running ? 'Pausar cronômetro' : 'Retomar cronômetro'}
      </button>
      {allowReset ? <button type="button" className="btn btn-outline btn-small" disabled={clockDisabled} onClick={() => changeClock('reset')}>{pendingAction === 'reset' ? 'Zerando…' : 'Zerar cronômetro'}</button> : null}
    </div>
    <small>Pausar o cronômetro mantém a partida ao vivo e os palpites bloqueados. O término depende do responsável.</small>
    {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
    <MatchPeriodControl game={game} disabled={disabled || busy} />
  </div>
}
