import { useEffect } from 'react'

/** 所有解锁页面共用同一个空闲计时器。后台定时器被暂停时，回到页面先核对截止时间。 */
export function useAutoLock(lock: () => void, minutes: number, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    let timer: number
    const delay = minutes * 60000
    let deadline = Date.now() + delay
    function check() {
      if (Date.now() >= deadline) lock()
    }
    function activity() {
      if (Date.now() >= deadline) return lock()
      deadline = Date.now() + delay
      window.clearTimeout(timer)
      timer = window.setTimeout(lock, delay)
    }
    activity()
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'mousemove']
    for (const e of events) document.addEventListener(e, activity, true)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', check)
    return () => {
      clearTimeout(timer)
      for (const e of events) document.removeEventListener(e, activity, true)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pageshow', check)
    }
  }, [lock, minutes, enabled])
}
