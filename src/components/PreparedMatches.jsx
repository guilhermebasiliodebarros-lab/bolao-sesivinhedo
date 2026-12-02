import { useState } from 'react'
import { startPreparedGames } from '../services/bolaoService.js'
import { isMatchPrepared, matchStartChecklist, matchStartMessages, simultaneousStartMessages } from '../utils/matchStart.js'
import MatchDetails from './MatchDetails.jsx'
import MatchStartStatus from './MatchStartStatus.jsx'
import { formatDateTime } from '../utils/format.js'

export default function PreparedMatches({ games, conflictGames = games, teams, disabled, sport = '' }) {
  const [ids, setIds] = useState([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const ready = games.filter((game) => (!sport || game.sportId === sport || game.esporteNome === sport) && isMatchPrepared(game, teams))
    .map((game) => ({ game, messages: matchStartMessages(matchStartChecklist(game, { games: conflictGames })) }))
  const available = ready.filter(({ messages }) => !messages.length).length
  const selected = ready.filter(({ game }) => ids.includes(game.id))
  const selection = selected.map(({ game }) => game)
  const selectionMessages = selected.length > 12 ? ['Selecione até 12 partidas para iniciar juntas.']
    : selection.flatMap((game, index) => simultaneousStartMessages(game, selection.slice(0, index)))
  const selectedBlocked = selected.some(({ messages }) => messages.length)
  return <section className="prepared-matches" aria-label="Partidas prontas para iniciar"><div className="section-heading"><div><h3>Partidas preparadas</h3><p>Selecione as partidas que começarão juntas.</p></div><span>{available === 1 ? '1 pronta para iniciar' : `${available} prontas para iniciar`}</span></div>
    {ready.length ? <><div className="prepared-match-list">{ready.map(({ game, messages }) => {
      const checked = ids.includes(game.id)
      return <label className="prepared-match-row" key={game.id}>
        <input type="checkbox" checked={checked} disabled={busy || disabled || (messages.length > 0 && !checked)} onChange={(event) => setIds((current) => event.target.checked ? [...current, game.id] : current.filter((id) => id !== game.id))} />
        <span>
          <strong>{game.esporteNome} · {game.timeA} × {game.timeB}</strong>
          <small>{formatDateTime(game.dataHora)}</small>
          <MatchDetails game={game} compact />
          {messages.map((message) => <small className="prepared-match-blocked" key={message}>{message}</small>)}
        </span>
      </label>
    })}</div>{selectionMessages.length ? <MatchStartStatus messages={selectionMessages} /> : null}<button className="btn btn-primary" type="button" disabled={busy || disabled || selectedBlocked || !selected.length || Boolean(selectionMessages.length)} onClick={async () => {
      setBusy(true); setMessage(''); setFailed(false)
      try { await startPreparedGames(selection.map((game) => game.id)); setIds([]); setMessage(`${selected.length} partida(s) iniciada(s) juntas. Os palpites foram bloqueados e a TV atualizada.`) }
      catch (error) { setFailed(true); setMessage(error.message) } finally { setBusy(false) }
    }}>{busy ? 'Iniciando…' : `Iniciar ${selected.length || ''} partida(s) selecionada(s)`}</button></> : <p>Use Preparar partida e salve a conferência para deixar os jogos nesta lista.</p>}
    {message ? <div className={failed ? 'alert alert-error' : 'alert alert-success'} role={failed ? 'alert' : 'status'}>{message}</div> : null}
  </section>
}
