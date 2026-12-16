import { useEffect } from 'react'
import { CircleCheck, CircleAlert } from 'lucide-react'
import { useOverlay } from './useOverlay'

type Notice = { text: string; error: boolean }

/** 仅显示最近一次操作反馈。相同文案再次触发时重新计时。 */
export function useToast() {
  const { value: notice, open, key, show, close } = useOverlay<Notice>()
  useEffect(() => {
    if (!notice || !open) return
    const timer = window.setTimeout(close, notice.error ? 5500 : 2600)
    return () => window.clearTimeout(timer)
  }, [notice, open, close])

  function notify(text: string, error = false) {
    if (text) show({ text, error })
    else close()
  }

  const toast = notice && (
    <div
      key={key}
      className="notice"
      role={open ? (notice.error ? 'alert' : 'status') : undefined}
      aria-hidden={!open}
      aria-atomic="true"
      data-state={open ? 'open' : 'closed'}
      data-error={notice.error}
    >
      {notice.error ? <CircleAlert aria-hidden /> : <CircleCheck aria-hidden />}
      <span>{notice.text}</span>
    </div>
  )
  return { toast, notify }
}
