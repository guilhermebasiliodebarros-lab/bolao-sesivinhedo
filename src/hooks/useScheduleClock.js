import { useEffect, useState } from 'react'
import { eventDate } from '../utils/tvSchedule.js'

export default function useScheduleClock(games) {
  const [now, setNow] = useState(() => new Date())
  const nextStart = games.reduce((next, game) => {
    const start = eventDate(game.dataHora).getTime()
    return start > now.getTime() ? Math.min(next, start) : next
  }, Infinity)

  useEffect(() => {
    let timer
    const refresh = () => {
      window.clearTimeout(timer)
      const current = new Date()
      setNow(current)
      const untilStart = nextStart - current.getTime()
      timer = window.setTimeout(refresh, untilStart > 0 ? Math.min(30000, untilStart) : 30000)
    }
    timer = window.setTimeout(refresh, 0)
    const onVisible = () => { if (!document.hidden) refresh() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', refresh)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', refresh) }
  }, [nextStart])

  return now
}
