import { useRef, useState } from 'react'
import { useToast } from './useToast'
import { message } from './useVault'

/** 防止设置操作重复提交，并使用共用提示反馈结果。 */
export function useSettingsAction() {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const { toast, notify } = useToast()

  async function perform(action: () => Promise<void>, success: string) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    try {
      await action()
      notify(success)
    } catch (error) {
      notify(message(error), true)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return { toast, notify, busy, perform }
}
