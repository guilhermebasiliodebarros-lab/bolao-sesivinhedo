import { useRef, useState } from 'react'
import { useAuth } from '../context/useAuth.js'
import { useMatchOperations } from '../context/useMatchOperations.js'
import { scoreRevision } from '../utils/liveEvents.js'
import { getMatchState, MATCH_STATE } from '../utils/match.js'
import { scoreLabel } from '../utils/sportRules.js'
import SportScoreInputs from './SportScoreInputs.jsx'
import TieBreakInputs from './TieBreakInputs.jsx'

export default function ForceFinishGame({ game, disabled = false, onSaved }) {
  const { finalizeGame } = useMatchOperations()
  const { user } = useAuth()
  const [draft, setDraft] = useState(null)
  const [reason, setReason] = useState('Encerramento manual pela comissão.')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const lock = useRef(false)
  const current = () => ({ placarA: game.liveScoreA ?? 0, placarB: game.liveScoreB ?? 0, tieBreak: game.tieBreak, expectedScoreRevision: scoreRevision(game) })
  const stale = draft && draft.expectedScoreRevision !== scoreRevision(game)
  if (getMatchState(game) !== MATCH_STATE.LIVE) return null
  if (!draft) return <button type="button" className="btn btn-outline" disabled={disabled || busy} onClick={() => { setDraft(current()); setMessage('') }}>Forçar encerramento</button>
  return <form className="match-action-review force-finish-game" aria-label="Forçar encerramento da partida" onSubmit={async (event) => {
    event.preventDefault()
    if (lock.current || stale || disabled) return
    lock.current = true; setBusy(true); setMessage('')
    try {
      await finalizeGame({ gameId: game.id, ...draft, force: true, forceReason: reason, user })
      onSaved?.('Partida encerrada e retirada do placar ao vivo.')
      setDraft(null)
    } catch (error) { setMessage(error.message) }
    finally { lock.current = false; setBusy(false) }
  }}>
    <strong>Forçar encerramento de {game.timeA} × {game.timeB}</strong>
    <p>Confira o resultado final em {scoreLabel(game).toLowerCase()}. A partida será encerrada, o cronômetro será parado e o jogo sairá do placar da TV. Parciais inconsistentes ficarão guardadas no histórico.</p>
    <SportScoreInputs game={game} value={draft} disabled={busy || disabled} partials={false} showCurrentSet={false} onChange={(field, value) => setDraft((previous) => ({ ...previous, [field]: value }))} />
    <TieBreakInputs game={game} value={draft} disabled={busy || disabled} onChange={(tieBreak) => setDraft((previous) => ({ ...previous, tieBreak }))} />
    <label>Motivo do encerramento<textarea required minLength={3} maxLength={300} value={reason} disabled={busy || disabled} onChange={(event) => setReason(event.target.value)} /></label>
    {stale ? <p className="schedule-warning">O placar mudou. <button className="btn btn-outline btn-small" type="button" disabled={busy} onClick={() => setDraft(current())}>Usar placar atual</button></p> : null}
    {message ? <p className="alert alert-error" role="alert">{message}</p> : null}
    <div className="form-actions"><button className="btn btn-primary" type="submit" disabled={busy || disabled || stale}>{busy ? 'Encerrando…' : 'Confirmar encerramento forçado'}</button><button className="btn btn-outline" type="button" disabled={busy} onClick={() => setDraft(null)}>Voltar</button></div>
  </form>
}
