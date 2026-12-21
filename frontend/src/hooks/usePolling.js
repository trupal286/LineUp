import { useEffect, useRef } from 'react'

/**
 * Runs a callback every `intervalMs` while the browser tab is visible.
 * Pauses automatically when hidden, refreshes once on tab focus, and stops on unmount.
 */
export default function usePolling(callback, intervalMs = 10000, enabled = true) {
  const callbackRef = useRef(callback)

  useEffect(() => {
    callbackRef.current = callback
  }, [callback])

  useEffect(() => {
    if (!enabled || intervalMs <= 0) return undefined

    let timerId = null

    function startTimer() {
      if (timerId !== null) return
      timerId = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          callbackRef.current?.()
        }
      }, intervalMs)
    }

    function stopTimer() {
      if (timerId !== null) {
        window.clearInterval(timerId)
        timerId = null
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        callbackRef.current?.()
        startTimer()
      } else {
        stopTimer()
      }
    }

    if (document.visibilityState === 'visible') {
      startTimer()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      stopTimer()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [intervalMs, enabled])
}
