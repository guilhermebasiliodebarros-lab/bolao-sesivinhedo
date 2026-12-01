import { useEffect, useState } from 'react'
import { TEAM_CONSULTATION_SECTIONS, teamConsultationHash, teamConsultationRoute } from '../utils/teamConsultation.js'
import { standingsGames } from '../utils/tournamentExplorer.js'
import { getTeamConsultationToken, readTeamConsultation } from '../services/teamConsultation.js'
import { CalendarContent } from './Calendario.jsx'
import { RegulationsContent } from './Regulations.jsx'
import { AthleteStatisticsPanel } from './AthleteStatistics.jsx'
import InterclassStandingsPanel from './InterclassTable.jsx'
import LoadingState from './LoadingState.jsx'
import './TeamConsultation.css'

const REFRESH_MS = 45000

function useConsultationFeed(token) {
  const [feed, setFeed] = useState(null)

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    let data, revision, timer, pending = false

    const refresh = async () => {
      if (controller.signal.aborted || pending || document.hidden) return
      pending = true
      try {
        const result = await readTeamConsultation(token, revision ?? null, controller.signal)
        revision = result.revision
        data = result.data || data
        if (!controller.signal.aborted) setFeed({ token, data })
      } catch (error) {
        if (controller.signal.aborted) return
        if (error.code === 'permission-denied') {
          data = null
          revision = null
          setFeed({ token, error: error.message })
        } else {
          setFeed({ token, data, error: data ? 'Exibindo a última atualização. Os dados serão atualizados quando a conexão voltar.' : 'Não foi possível carregar a consulta. Confira sua conexão e tente novamente.' })
        }
      } finally {
        pending = false
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, REFRESH_MS)
      }
    }

    const reconnect = () => {
      window.clearTimeout(timer)
      void refresh()
    }
    void refresh()
    document.addEventListener('visibilitychange', reconnect)
    window.addEventListener('online', reconnect)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', reconnect)
      window.removeEventListener('online', reconnect)
    }
  }, [token])

  return feed?.token === token ? feed : null
}

function ConsultationContent({ section, data }) {
  if (section === 'regulamentos') return <RegulationsContent sports={data.sports} />
  if (section === 'estatisticas') return <section className="page-shell athlete-statistics-page">
    <h1>Estatísticas</h1><AthleteStatisticsPanel games={data.games} realtime={false} />
  </section>
  if (section === 'classificacoes') return <section className="page-shell">
    <h1>Classificações</h1><InterclassStandingsPanel games={standingsGames(data.games)} sports={data.sports} teams={data.teams} consultation />
  </section>
  return <CalendarContent games={data.games} consultation />
}

export default function TeamConsultation({ supportUser, authLoading, onNavigate }) {
  const [route, setRoute] = useState(() => teamConsultationRoute(window.location.hash))
  const [share, setShare] = useState(null)
  const [copyMessage, setCopyMessage] = useState('')
  const [manualCopy, setManualCopy] = useState(false)
  const shared = supportUser && share?.uid === supportUser.uid ? share : null
  const token = route?.token || shared?.token || ''
  const section = route?.section || 'calendario'
  const feed = useConsultationFeed(token)

  useEffect(() => {
    const updateRoute = () => setRoute(teamConsultationRoute(window.location.hash))
    window.addEventListener('hashchange', updateRoute)
    return () => window.removeEventListener('hashchange', updateRoute)
  }, [])

  useEffect(() => {
    if (!supportUser || route?.token) return
    const controller = new AbortController()
    getTeamConsultationToken(supportUser, controller.signal).then((accessToken) => {
      if (!controller.signal.aborted) setShare({ uid: supportUser.uid, token: accessToken })
    }).catch(() => {
      if (!controller.signal.aborted) setShare({ uid: supportUser.uid, error: 'O link de consulta está indisponível no momento.' })
    })
    return () => controller.abort()
  }, [supportUser, route?.token])

  const link = new URL(window.location.pathname + teamConsultationHash(token), window.location.origin).href
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopyMessage('Link copiado.')
      setManualCopy(false)
    } catch {
      setCopyMessage('Selecione e copie o link de consulta.')
      setManualCopy(true)
    }
  }

  let content
  if (feed?.data) {
    content = <>
      {feed.error ? <p className="alert" role="status">{feed.error}</p> : null}
      <ConsultationContent section={section} data={feed.data} />
    </>
  } else if (token || supportUser || authLoading) {
    content = <LoadingState label={token ? 'Carregando a consulta…' : 'Buscando o link de consulta…'} error={feed?.error || shared?.error} />
  } else {
    content = <p className="alert" role="status">Abra o link de consulta enviado pela organização à sua equipe.</p>
  }

  return <main className="team-consultation" id="main-content" tabIndex={-1}>
    <header className="team-consultation-header">
      <img src="/logo-interclasse.webp" alt="Interclasse SESI Vinhedo" />
      <strong>Consulta das equipes</strong>
      {supportUser ? <div className="team-consultation-actions">
        {feed?.data ? <button type="button" className="btn btn-primary btn-small" onClick={copyLink}>Copiar link de consulta</button> : null}
        <button type="button" className="btn btn-outline btn-small" onClick={() => onNavigate('admin')}>Voltar ao painel</button>
      </div> : null}
    </header>
    {copyMessage && supportUser ? <p className="form-hint" role="status">{copyMessage}</p> : null}
    {manualCopy && supportUser ? <label className="team-consultation-link">Link para as equipes<input readOnly value={link} onFocus={(event) => event.target.select()} /></label> : null}
    {token ? <nav className="team-consultation-nav" aria-label="Consulta do Interclasse">
      {TEAM_CONSULTATION_SECTIONS.map((item) => <a key={item.id} href={teamConsultationHash(token, item.id)} aria-current={section === item.id ? 'page' : undefined}>{item.label}</a>)}
    </nav> : null}

    {content}
  </main>
}
