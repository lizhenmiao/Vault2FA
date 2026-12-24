import { useEffect, useState } from 'react'
import { CheckCircle2, XCircle, AlertCircle, X } from 'lucide-react'
import { cn } from '@/utils/cn'

import type { Toast } from '@/hooks/useToast'
import { Button } from './Button'

interface ToastNotificationProps {
  toast: Toast | null
  onClose: () => void
}

const icons = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertCircle,
  info: AlertCircle,
}

const colors = {
  success: 'bg-green-500/90',
  error: 'bg-destructive/90',
  warning: 'bg-orange-500/90',
  info: 'bg-blue-500/90',
}

/**
 * Toast 通知组件
 *
 * - 右上角吐司通知
 * - 成功/失败/警告/信息四种类型
 * - 自动消失（可配置时长）
 */
export function ToastNotification({ toast, onClose }: ToastNotificationProps) {
  if (!toast) return null
  return <Notice key={toast.id} toast={toast} onClose={onClose} />
}

function Notice({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const timer = visible
      ? setTimeout(() => setVisible(false), toast.duration || 3000)
      : setTimeout(onClose, 300)
    return () => clearTimeout(timer)
  }, [toast, onClose, visible])

  const Icon = icons[toast.type]

  return (
    <div
      className={cn(
        'fixed top-4 right-4 z-[300] flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg text-white backdrop-blur-sm transition-all duration-300 max-w-sm',
        colors[toast.type],
        visible ? 'animate-in slide-in-from-top-2' : 'animate-out slide-out-to-top-2 opacity-0'
      )}
    >
      <Icon className="h-5 w-5 flex-shrink-0" />
      <p className="text-sm font-medium flex-1">{toast.message}</p>
      <Button type="button" variant="ghost" size="icon" aria-label="关闭提示"
        onClick={() => setVisible(false)}
        className="flex-shrink-0 opacity-70 hover:opacity-100 transition-opacity"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  )
}
