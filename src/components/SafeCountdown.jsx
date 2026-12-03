import { useEffect, useState } from 'react'
import { getSafeUntil } from './donationStore.js'

// Current time, refreshed every second
export function useNow() {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  return now
}

function SafeCountdown({ item, now, hindi }) {
  const left = getSafeUntil(item) - now

  if (left <= 0) {
    return (
      <p className="countdown expired">
        ⛔ {hindi ? 'सुरक्षित समय समाप्त' : 'Safe time over'}
      </p>
    )
  }

  const hours = Math.floor(left / 3600000)
  const minutes = Math.floor((left % 3600000) / 60000)
  const seconds = Math.floor((left % 60000) / 1000)
  const pad = (n) => String(n).padStart(2, '0')

  return (
    <p className={left < 3600000 ? 'countdown urgent' : 'countdown'}>
      ⏱️ {hindi ? 'सुरक्षित समय बाकी' : 'Safe time left'}:{' '}
      <strong>{pad(hours)}:{pad(minutes)}:{pad(seconds)}</strong>
    </p>
  )
}

export default SafeCountdown
