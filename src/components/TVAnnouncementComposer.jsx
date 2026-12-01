import { useId, useRef, useState } from 'react'
import useModalDialog from '../hooks/useModalDialog.js'
import { saveAnnouncement } from '../services/bolaoService.js'
import { getMatchState, MATCH_STATE } from '../utils/match.js'
import { matchVenueLabel } from '../utils/matchVenue.js'
import { TV_ANNOUNCEMENT_TYPES } from '../utils/tvAnnouncements.js'
import { eventDate, SCHOOL_TIMEZONE } from '../utils/tvSchedule.js'

const gameTime = new Intl.DateTimeFormat('pt-BR', { timeZone: SCHOOL_TIMEZONE, hour: '2-digit', minute: '2-digit' })

export function TVAnnouncementForm({ games, draft, onChange, onPublish, inputRef, saving, disabled, replacing }) {
  const callableGames = games.filter((game) => !game.seedLabelA && !game.seedLabelB && [MATCH_STATE.SCHEDULED, MATCH_STATE.LIVE].includes(getMatchState(game)))
  const prepareCall = (id) => {
    const game = callableGames.find((item) => item.id === id)
    if (!game) { onChange({ ...draft, gameId: '' }); return }
    const start = eventDate(game.dataHora)
    const time = getMatchState(game) === MATCH_STATE.SCHEDULED && Number.isFinite(start.getTime()) ? ` às ${gameTime.format(start)}` : ''
    const venue = matchVenueLabel(game)
    onChange({
      gameId: id,
      type: 'chamada',
      text: `${game.timeA} e ${game.timeB}, preparem-se para a partida de ${game.esporteNome}${time}${venue ? ` em ${venue}` : ''}.`.slice(0, 240),
    })
  }
  const canPublish = !disabled && draft.text.trim()

  return <form className="broadcast-form" onSubmit={(event) => { event.preventDefault(); if (canPublish) onPublish() }}>
    <div className="form-grid">
      <label>Preparar chamada de uma partida
        <select value={draft.gameId} disabled={disabled} onChange={(event) => prepareCall(event.target.value)}>
          <option value="">Selecione uma partida</option>
          {callableGames.map((game) => <option key={game.id} value={game.id}>{game.esporteNome} · {game.timeA} × {game.timeB}{game.venue ? ` · ${game.venue}` : ''}</option>)}
        </select>
      </label>
      <label>Tipo
        <select value={draft.type} disabled={disabled} onChange={(event) => onChange({ ...draft, type: event.target.value })}>
          {Object.entries(TV_ANNOUNCEMENT_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>
    <label>Mensagem para os alunos
      <textarea ref={inputRef} required maxLength="240" rows="3" value={draft.text} disabled={disabled} onChange={(event) => onChange({ ...draft, text: event.target.value })} placeholder="Turmas 8º A e 8º B, dirijam-se à Quadra 2." />
    </label>
    <small>{draft.text.length}/240 caracteres{replacing ? ' · Um novo aviso substitui o que está na tela.' : ''}</small>
    <button className="btn btn-primary" type="submit" disabled={!canPublish}>{saving ? 'Publicando…' : 'Publicar na TV'}</button>
  </form>
}

export default function TVAnnouncementDialog({ games, announcement, online, onClose }) {
  const dialogRef = useRef(null)
  const pending = useRef(false)
  const titleId = useId()
  const [draft, setDraft] = useState({ gameId: '', type: 'aviso', text: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useModalDialog(dialogRef)

  const publish = async () => {
    if (pending.current || !online) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      await saveAnnouncement({ text: draft.text, type: draft.type })
      onClose()
    } catch (failure) {
      setError(failure?.message || 'Não foi possível publicar o aviso. Tente novamente.')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return <dialog ref={dialogRef} className="sb-settings sb-announcement-dialog" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); if (!saving) onClose() }}>
    <header>
      <h2 id={titleId}>Enviar aviso para a TV</h2>
      <button type="button" aria-label="Fechar envio de aviso" disabled={saving} onClick={onClose}>×</button>
    </header>
    <p>O aviso aparece nas telas conectadas por 30 segundos.</p>
    <TVAnnouncementForm games={games} draft={draft} onChange={setDraft} onPublish={publish} disabled={saving || !online} saving={saving} replacing={Boolean(announcement)} />
    {error || !online ? <p className="sb-announcement-error" role="alert">{online ? error : 'Sem conexão. Aguarde a reconexão para publicar.'}</p> : null}
  </dialog>
}
