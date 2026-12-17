import { usePendingAction } from './usePendingAction'
import { useToast } from './useToast'
import { message } from './useVault'

/** 防止设置操作重复提交，并使用共用提示反馈结果。 */
export function useSettingsAction() {
  const { busy: pending, perform: run } = usePendingAction()
  const { toast, notify } = useToast()

  function perform(action: () => Promise<void>, success: string, name = 'save') {
    return run(name, async () => {
      try {
        await action()
        notify(success)
      } catch (error) {
        notify(message(error), true)
      }
    })
  }

  return { toast, notify, busy: Boolean(pending), pending, perform }
}
