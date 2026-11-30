import ShiftSelector from './ShiftSelector.jsx'
import useSearchFocus from '../hooks/useSearchFocus.js'
import { getGameShift } from '../utils/schoolShifts.js'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/useAuth.js'
import { canEditPrediction, GAME_STATUS, subscribeGames, subscribeUserPredictions } from '../services/bolaoService.js'
import { gameMatchesSearch, getUniqueGamePhases } from '../utils/game.js'
import { formatCalendarDay, getCalendarDays, groupCalendarDays } from '../utils/calendarExplorer.js'
import { schoolDay } from '../utils/tvSchedule.js'
import SportFilter from './SportFilter.jsx'
import { getMatchState, getMatchCondition, MATCH_STATE } from '../utils/match.js'
import EmptyState from './EmptyState.jsx'
import GameCard from './GameCard.jsx'
import LoadingState from './LoadingState.jsx'

const ALL_ITEMS_FILTER = 'all'

const filters = [
  { id: ALL_ITEMS_FILTER, label: 'Todos' },
  { id: 'ao-vivo', label: 'Ao vivo' },
  { id: 'postponed', label: 'Adiados' },
  { id: 'cancelled', label: 'Cancelados' },
  { id: 'walkover', label: 'W.O.' },
  { id: GAME_STATUS.OPEN, label: 'Abertos' },
  { id: GAME_STATUS.CLOSED, label: 'Palpites fechados' },
  { id: GAME_STATUS.FINISHED, label: 'Finalizados' },
]

export default function Jogos({ onNavigate, onQuickMode, focusTarget }) {
  const { user, isParticipant, isMaster } = useAuth()
  const [games, setGames] = useState([])
  const [predictions, setPredictions] = useState([])
  const [predictionUser, setPredictionUser] = useState(null)
  const [activeFilter, setActiveFilter] = useState(() => isParticipant && !focusTarget ? GAME_STATUS.OPEN : ALL_ITEMS_FILTER)
  const [sportFilter, setSportFilter] = useState(focusTarget?.sportId || ALL_ITEMS_FILTER)
  const [turno, setTurno] = useState('')
  const [day, setDay] = useState('')
  const [phaseFilter, setPhaseFilter] = useState(ALL_ITEMS_FILTER)
  const [searchTerm, setSearchTerm] = useState(focusTarget?.searchText || '')
  const [focusedGame, setFocusedGame] = useState(focusTarget?.gameId || '')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const unsubscribeGames = subscribeGames(
      (items) => {
        setGames(items)
        setLoading(false)
      },
      setError,
    )

    return unsubscribeGames
  }, [])

  useEffect(() => {
    if (!user) {
      return () => {}
    }

    return subscribeUserPredictions(user.uid, (items) => { setPredictions(items); setPredictionUser(user.uid) }, setError)
  }, [user])

  const predictionsByGame = useMemo(() => {
    return new Map((user && predictionUser === user.uid ? predictions : []).map((prediction) => [prediction.gameId, prediction]))
  }, [predictions, predictionUser, user])
  const dateOptions = useMemo(() => getCalendarDays(games), [games])
  const gamesForDay = useMemo(() => day ? games.filter((game) => schoolDay(game.dataHora) === day) : games, [games, day])
  const openGamesAll = useMemo(() => gamesForDay.filter(canEditPrediction), [gamesForDay])
  const pendingOpenGames = useMemo(
    () => openGamesAll.filter((game) => !predictionsByGame.has(game.id)),
    [openGamesAll, predictionsByGame],
  )
  const allOpenGamesGuessed = Boolean(isParticipant && openGamesAll.length > 0 && pendingOpenGames.length === 0)
  const sportGames = useMemo(() => gamesForDay.filter((game) => (!turno || getGameShift(game) === turno) && (sportFilter === ALL_ITEMS_FILTER || game.sportId === sportFilter || game.esporteNome === sportFilter)), [gamesForDay, sportFilter, turno])
  const gameCounts = useMemo(
    () => ({
      [ALL_ITEMS_FILTER]: sportGames.length,
      'ao-vivo': sportGames.filter((game) => getMatchState(game) === MATCH_STATE.LIVE).length,
      postponed: sportGames.filter((game) => getMatchCondition(game) === 'postponed').length,
      cancelled: sportGames.filter((game) => getMatchCondition(game) === 'cancelled').length,
      walkover: sportGames.filter((game) => getMatchCondition(game) === 'walkover').length,
      [GAME_STATUS.OPEN]: sportGames.filter(canEditPrediction).length,
      [GAME_STATUS.CLOSED]: sportGames.filter((game) => game.status === GAME_STATUS.CLOSED || (game.status === GAME_STATUS.OPEN && !canEditPrediction(game))).length,
      [GAME_STATUS.FINISHED]: sportGames.filter((game) => game.status === GAME_STATUS.FINISHED).length,
    }),
    [sportGames],
  )
  const guessedOpenGames = Math.max(openGamesAll.length - pendingOpenGames.length, 0)
  const guessProgress = openGamesAll.length ? Math.round((guessedOpenGames / openGamesAll.length) * 100) : 0

  const phaseOptions = useMemo(() => getUniqueGamePhases(games), [games])
  const visibleGames = useMemo(() => {
    return sportGames.filter((game) => {
      const matchesStatus = activeFilter === ALL_ITEMS_FILTER || (activeFilter === GAME_STATUS.OPEN ? canEditPrediction(game) : activeFilter === GAME_STATUS.CLOSED ? game.status === GAME_STATUS.CLOSED || (game.status === GAME_STATUS.OPEN && !canEditPrediction(game)) : activeFilter === 'ao-vivo' ? getMatchState(game) === MATCH_STATE.LIVE : ['postponed', 'cancelled', 'walkover'].includes(activeFilter) ? getMatchCondition(game) === activeFilter : game.status === activeFilter)
      const matchesPhase = phaseFilter === ALL_ITEMS_FILTER || game.fase === phaseFilter

      return (!focusedGame || game.id === focusedGame) && matchesStatus && matchesPhase && gameMatchesSearch(game, searchTerm)
    })
  }, [activeFilter, sportGames, phaseFilter, searchTerm, focusedGame])
  useSearchFocus(focusedGame, !loading && (!isParticipant || predictionUser === user?.uid), 'game-')
  const groupedGames = useMemo(() => groupCalendarDays(visibleGames), [visibleGames])

  if (loading || (isParticipant && predictionUser !== user?.uid)) {
    return <LoadingState label="Buscando jogos…" variant="cards" count={6} error={error} />
  }

  return (
    <section className="page-shell">
      <div className="page-heading with-actions">
        <div>
          <span className="eyebrow">Jogos e palpites</span>
          <h1>Calendário de jogos</h1>
          <p>Envie ou altere seus palpites até a comissão iniciar a partida.</p>
        </div>
        {!user ? (
          <button className="btn btn-primary" type="button" onClick={() => onNavigate('login')}>
            Entrar para palpitar
          </button>
        ) : null}
        {isMaster ? <span className="master-route-note">Logado como usuário master</span> : null}
        {isParticipant && onQuickMode ? <button className="btn btn-primary" type="button" onClick={onQuickMode}>Palpite rápido</button> : null}
      </div>

      {user && !isParticipant && !isMaster ? (
        <div className="alert alert-error">Seu perfil ainda não está liberado para palpites.</div>
      ) : null}

      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
      {focusTarget && (focusedGame || searchTerm) ? <div className="search-focus-note"><span>Resultado da busca: <strong>{focusTarget.label}</strong></span><button className="btn btn-outline btn-small" type="button" onClick={() => { setFocusedGame(''); setSearchTerm(''); setSportFilter(ALL_ITEMS_FILTER) }}>Ver todos os jogos</button></div> : null}

      <section className="match-center-panel" aria-label="Resumo dos jogos">
        <div>
          <span className="eyebrow">Central de jogos</span>
          <h2>{pendingOpenGames.length ? `${pendingOpenGames.length} palpite(s) pendente(s)` : 'Nenhum palpite pendente'}</h2>
          <p>
            {openGamesAll.length
              ? `${guessedOpenGames} de ${openGamesAll.length} jogo(s) aberto(s) já têm palpite.`
              : 'Os jogos disponíveis para palpitar aparecem na aba Abertos.'}
          </p>
          <div className="progress-track" aria-label={`Progresso dos palpites ${guessProgress}%`}>
            <span style={{ width: `${guessProgress}%` }} />
          </div>
        </div>
        <div className="quick-stat-grid" aria-label="Contadores de jogos">
          <span>
            <strong>{gamesForDay.length}</strong>
            Total
          </span>
          <span>
            <strong>{openGamesAll.length}</strong>
            Abertos
          </span>
          <span>
            <strong>{pendingOpenGames.length}</strong>
            Faltam
          </span>
          <span>
            <strong>{gamesForDay.filter((game) => game.status === GAME_STATUS.FINISHED).length}</strong>
            Finalizados
          </span>
        </div>
      </section>

      {allOpenGamesGuessed ? (
        <div className="completion-banner" role="status">
          <div>
            <span className="eyebrow">Tudo em dia</span>
            <strong>{day ? 'Você já palpitou todos os jogos abertos deste dia.' : 'Você já palpitou todos os jogos abertos.'}</strong>
            <p>Agora é só acompanhar os resultados e esperar a organização liberar novos jogos.</p>
          </div>
          <button className="btn btn-outline btn-small" type="button" onClick={() => onNavigate('palpites')}>
            Ver meus palpites
          </button>
        </div>
      ) : null}

      <div className="school-shift-filter"><ShiftSelector value={turno} onChange={setTurno} /></div>
      <SportFilter games={games.filter((game) => !turno || getGameShift(game) === turno)} value={sportFilter} onChange={setSportFilter} allValue={ALL_ITEMS_FILTER} turno={turno} />

      <div className="segmented-control" role="tablist" aria-label="Filtro de jogos">
        {filters.map((filter) => (
          <button
            className={activeFilter === filter.id ? 'is-active' : ''}
            key={filter.id}
            type="button"
            aria-pressed={activeFilter === filter.id}
            onClick={() => setActiveFilter(filter.id)}
          >
            {filter.label} ({gameCounts[filter.id] || 0})
          </button>
        ))}
      </div>

      <div className="public-filter-panel public-filter-panel-compact">
        <label>
          Dia dos jogos
          <select value={day} onChange={(event) => setDay(event.target.value)}>
            <option value="">Todos os dias</option>
            {dateOptions.map((date) => <option value={date} key={date}>{formatCalendarDay(date)}</option>)}
          </select>
        </label>
        <label>
          Buscar
          <input
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Time, esporte, fase..."
          />
        </label>
        <label>
          Fase
          <select value={phaseFilter} onChange={(event) => setPhaseFilter(event.target.value)}>
            <option value={ALL_ITEMS_FILTER}>Todas</option>
            {phaseOptions.map((phase) => (
              <option value={phase} key={phase}>
                {phase}
              </option>
            ))}
          </select>
        </label>
      </div>

      {groupedGames.length ? (
        <div className="game-groups">
          {groupedGames.map((group) => (
            <section className="game-group" key={group.id}>
              <div className="section-heading">
                <h2>{group.nome}</h2>
              </div>
              <div className="game-grid">
                {group.games.map((game) => (
                  <GameCard
                    key={game.id}
                    game={game}
                    existingPrediction={predictionsByGame.get(game.id)}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="game-grid">
          <EmptyState
            title="Nenhum jogo encontrado"
            description="Escolha outro dia ou ajuste os filtros para ver mais partidas."
            action={
              <button className="btn btn-outline" type="button" onClick={() => onNavigate('classificacao')}>
                Ver ranking
              </button>
            }
          />
        </div>
      )}
    </section>
  )
}
