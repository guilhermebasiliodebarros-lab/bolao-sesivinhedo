import { useEffect, useRef, useState } from 'react'
import { saveAnnouncement, setAnnouncementActive, subscribeAnnouncements, subscribeBroadcastSettings, saveBroadcastSettings, subscribeTVAnnouncement } from '../services/bolaoService.js'
import { formatDateTime, toDate } from '../utils/format.js'
import { buildAutomaticCalls, DEFAULT_BROADCAST_SETTINGS } from '../utils/automaticCalls.js'
import { activeTVAnnouncement, TV_ANNOUNCEMENT_TYPES } from '../utils/tvAnnouncements.js'
import { TVAnnouncementForm } from './TVAnnouncementComposer.jsx'

function AutomaticCallsSettings({ games }) {
  const [settings, setSettings] = useState(DEFAULT_BROADCAST_SETTINGS)
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => subscribeBroadcastSettings(setSettings, (error) => { setMessage(error); setFailed(true) }), [])
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(timer) }, [])
  const value = draft || settings
  const calls = buildAutomaticCalls(games, settings, now)
  return <form className="automatic-calls-settings" onSubmit={async (event) => {
    event.preventDefault(); setBusy(true); setMessage(''); setFailed(false)
    try { await saveBroadcastSettings(value); setDraft(null); setMessage('Configurações da TV atualizadas.') } catch (error) { setFailed(true); setMessage(error.message) } finally { setBusy(false) }
  }}><fieldset disabled={busy}><legend>Chamadas automáticas antes dos jogos</legend><label className="match-checkbox"><input type="checkbox" checked={value.autoCallsEnabled} onChange={(event) => setDraft({ ...value, autoCallsEnabled: event.target.checked })} />Ativar chamadas automáticas na TV</label><label>Antecedência da chamada<select value={value.leadMinutes} onChange={(event) => setDraft({ ...value, leadMinutes: Number(event.target.value) })}>{[5, 10, 15, 20, 30].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutos antes</option>)}</select></label><label className="match-checkbox"><input type="checkbox" checked={value.showMatchClock !== false} onChange={(event) => setDraft({ ...value, showMatchClock: event.target.checked })} />Exibir cronômetros das partidas ao vivo na TV</label><p>A TV chama as duas equipes pelo nome, com esporte, local e horário. A chamada sai ao iniciar a partida ou atingir o horário programado. Jogos adiados, cancelados ou com equipes a definir ficam fora.</p><button className="btn btn-primary" type="submit">{busy ? 'Salvando…' : 'Salvar configurações da TV'}</button></fieldset><div className="automatic-calls-preview"><strong>{calls.length} chamada(s) automática(s) em exibição agora</strong>{calls.slice(0, 8).map((call) => <p key={call.id}>{call.text}</p>)}{!calls.length ? <p>As chamadas aparecerão quando os próximos jogos entrarem na antecedência configurada.</p> : null}</div>{message ? <div className={failed ? 'alert alert-error' : 'alert alert-success'} role={failed ? 'alert' : 'status'}>{message}</div> : null}</form>
}

export default function BroadcastAdmin({ games, onDelete, saving: parentSaving }) {
  const [messages, setMessages] = useState([])
  const [broadcast, setBroadcast] = useState(null)
  const [draft, setDraft] = useState({ gameId: '', type: 'aviso', text: '' })
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [failed, setFailed] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const busy = useRef(false)
  const messageInput = useRef(null)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    const reportError = (error) => { if (error) { setNotice(error); setFailed(true) } }
    const stopHistory = subscribeAnnouncements(setMessages, reportError, true)
    const stopBroadcast = subscribeTVAnnouncement(setBroadcast, reportError)
    return () => { stopHistory(); stopBroadcast() }
  }, [])

  const disabled = saving || parentSaving
  const currentId = activeTVAnnouncement(broadcast, now)?.id
  const act = async (action, message) => {
    if (busy.current || parentSaving) return
    busy.current = true
    setSaving(true)
    setNotice('')
    setFailed(false)
    try {
      await action()
      setNotice(message)
    } catch (error) {
      setFailed(true)
      setNotice(error.message)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const publish = () => {
    void act(async () => {
      await saveAnnouncement({ text: draft.text, type: draft.type })
      setDraft({ ...draft, text: '', gameId: '' })
    }, 'Aviso publicado na TV.')
  }

  const reuse = (message) => {
    setDraft({ gameId: '', type: message.type, text: message.text })
    messageInput.current?.focus()
  }

  return <section className="broadcast-admin" aria-label="Avisos e chamadas da TV">
    <div className="section-heading">
      <div><h2>Avisos e chamadas da TV</h2><p>O aviso ocupa a tela por 30 segundos. Com a sirene ativada na TV, ela toca por 5 segundos.</p></div>
    </div>
    <TVAnnouncementForm games={games} draft={draft} onChange={setDraft} onPublish={publish} inputRef={messageInput} disabled={disabled} saving={saving} replacing={Boolean(currentId)} />
    {notice ? <div className={failed ? 'alert alert-error' : 'alert alert-success'} role={failed ? 'alert' : 'status'}>{notice}</div> : null}
    <AutomaticCallsSettings games={games} />
    <div className="broadcast-history">
      {messages.map((message) => {
        const isScreen = message.presentation === 'screen'
        const onScreen = message.id === currentId
        const expired = toDate(message.expiresAt).getTime() <= now
        const status = isScreen ? onScreen ? 'Na TV' : 'Encerrado' : !message.active ? 'Oculto' : expired ? 'Expirado' : 'Na faixa de avisos'
        return <article key={message.id}>
          <div><span className="eyebrow">{TV_ANNOUNCEMENT_TYPES[message.type] || 'Aviso'} · {status}</span><strong>{message.text}</strong><small>{isScreen ? formatDateTime(message.createdAt) : `Até ${formatDateTime(message.expiresAt)}`}</small></div>
          <div className="form-actions">
            {onScreen ? <button className="btn btn-outline btn-small" type="button" disabled={disabled} onClick={() => act(() => setAnnouncementActive(message.id, false), 'Aviso encerrado.')}>Encerrar aviso</button>
              : isScreen ? <button className="btn btn-outline btn-small" type="button" disabled={disabled} onClick={() => reuse(message)}>Reutilizar mensagem</button>
                : <button className="btn btn-outline btn-small" type="button" disabled={disabled || expired} onClick={() => act(() => setAnnouncementActive(message.id, !message.active), 'Aviso atualizado.')}>{message.active ? 'Ocultar' : 'Exibir'}</button>}
            <button className="btn btn-ghost btn-small" type="button" disabled={disabled} onClick={() => onDelete(message)}>Remover</button>
          </div>
        </article>
      })}
    </div>
  </section>
}
