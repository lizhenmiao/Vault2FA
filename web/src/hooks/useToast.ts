import { useCallback, useState } from 'react'

export type ToastType = 'success' | 'error' | 'warning' | 'info'

export interface Toast {
  id: string
  type: ToastType
  message: string
  duration?: number
}

/**
 * Toast 管理 Hook
 *
 * 用法：
 * const { toast, showToast, hideToast } = useToast()
 * showToast({ type: 'success', message: '添加成功' })
 */
export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null)

  const showToast = (params: Omit<Toast, 'id'>) => {
    setToast({
      ...params,
      id: Date.now().toString(),
    })
  }

  const hideToast = useCallback(() => setToast(null), [])

  return { toast, showToast, hideToast }
}
