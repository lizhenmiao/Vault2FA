import { useRef, useState } from 'react'

/** 同步拦截重复提交，并记录当前操作以展示对应的加载状态。 */
export function usePendingAction() {
  const pending = useRef(false)
  const [busy, setBusy] = useState<string>()

  async function perform(label: string, action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(label)
    try {
      await action()
    } finally {
      pending.current = false
      setBusy(undefined)
    }
  }

  return { busy, perform }
}
