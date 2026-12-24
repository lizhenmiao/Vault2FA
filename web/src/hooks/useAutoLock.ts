import { useEffect } from 'react'

/**
 * 自动锁定 hook
 *
 * 监测用户活动，在无操作一段时间后触发回调
 *
 * @param onTimeout - 超时回调函数
 * @param timeoutMinutes - 超时时间（分钟），默认 5
 * @param enabled - 是否启用，默认 true
 */
export function useAutoLock(
  onTimeout: () => void,
  timeoutMinutes: number = 5,
  enabled: boolean = true
) {
  useEffect(() => {
    if (!enabled) return
    let timer: number
    function resetTimer() {
      window.clearTimeout(timer)
      timer = window.setTimeout(onTimeout, timeoutMinutes * 60000)
    }
    const events = ['pointerdown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click']
    resetTimer()
    for (const event of events) document.addEventListener(event, resetTimer, true)
    return () => {
      for (const event of events) document.removeEventListener(event, resetTimer, true)
      window.clearTimeout(timer)
    }
  }, [enabled, timeoutMinutes, onTimeout])
}
