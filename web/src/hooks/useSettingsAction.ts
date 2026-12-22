import { message } from './useVault'
import { useState } from 'react'
import { usePendingAction } from './usePendingAction'
import { useOutletContext } from 'react-router-dom'
import type { useToast } from './useToast'

/** 子分区共用布局中的一个提示，避免多项操作的反馈重叠。 */
export function useSettingsNotice() {
  return useOutletContext<ReturnType<typeof useToast>['notify']>()
}

/** 防止设置操作重复提交，并使用共用提示反馈结果。 */
export function useSettingsAction() {
  const { busy: pending, perform: run } = usePendingAction()
  const notify = useSettingsNotice()
  const [error, setError] = useState('')

  function perform(action: () => Promise<void>, success: string, name = 'save') {
    return run(name, async () => {
      setError('')
      try {
        await action()
        notify(success)
      } catch (error) {
        const text = message(error)
        setError(text)
        notify(text, true)
      }
    })
  }

  return { notify, error, setError, busy: Boolean(pending), pending, perform }
}
