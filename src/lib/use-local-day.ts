import { useEffect, useState } from 'react'
import { localDay } from './personal'

export function useLocalDay() {
  const [day, setDay] = useState(() => localDay())
  useEffect(() => {
    let timer = 0
    const refresh = () => {
      window.clearTimeout(timer)
      const now = new Date()
      setDay(localDay(now))
      const midnight = new Date(now)
      midnight.setHours(24, 0, 0, 0)
      timer = window.setTimeout(refresh, midnight.getTime() - now.getTime() + 20)
    }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return day
}
