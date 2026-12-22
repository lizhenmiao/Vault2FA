import { useState, type ReactNode } from 'react'
import { usePendingAction } from '@/hooks/usePendingAction'
import { message } from '@/hooks/useVault'
import { BaseModal } from './BaseModal'
import { Button } from './Button'

interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children?: ReactNode
  confirmText?: string
  pendingText?: string
  cancelText?: string
  variant?: 'primary' | 'destructive'
  onConfirm: () => void | Promise<void>
}

/** 确认后执行异步操作，失败时保留弹窗和错误提示。 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmText = '确定',
  pendingText = '处理中…',
  cancelText = '取消',
  variant = 'primary',
  onConfirm,
}: ConfirmDialogProps) {
  const { busy, perform } = usePendingAction()
  const [error, setError] = useState('')
  const close = () => {
    if (!busy) onOpenChange(false)
  }
  function confirm() {
    void perform(pendingText, async () => {
      setError('')
      try {
        await onConfirm()
        onOpenChange(false)
      } catch (error) {
        setError(message(error))
      }
    })
  }

  return (
    <BaseModal
      open={open}
      onClose={close}
      busy={Boolean(busy)}
      title={title}
      description={description}
      error={error}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={close} disabled={Boolean(busy)}>
            {cancelText}
          </Button>
          <Button type="button" variant={variant} loading={Boolean(busy)} onClick={confirm}>
            {busy || confirmText}
          </Button>
        </>
      }
    >
      {children}

    </BaseModal>
  )
}
