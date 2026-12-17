import { useState } from 'react'
import { usePendingAction } from '@/hooks/usePendingAction'
import { message } from '@/hooks/useVault'
import {
  BaseModal,
  BaseModalDescription,
  BaseModalFooter,
  BaseModalHeader,
  BaseModalTitle,
} from './BaseModal'
import { Button } from './Button'

interface ConfirmDialogProps {
  open: boolean
  closing?: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  confirmText?: string
  pendingText?: string
  cancelText?: string
  variant?: 'default' | 'destructive'
  onConfirm: () => void | Promise<void>
}

/** 确认后执行异步操作，失败时保留弹窗和错误提示。 */
export function ConfirmDialog({
  open,
  closing,
  onOpenChange,
  title,
  description,
  confirmText = '确定',
  pendingText = '处理中…',
  cancelText = '取消',
  variant = 'default',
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
    <BaseModal open={open} closing={closing} onClose={close} hideCloseButton={Boolean(busy)}>
      <BaseModalHeader>
        <BaseModalTitle>{title}</BaseModalTitle>
        {description && (
          <div className="break-words">
            <BaseModalDescription>{description}</BaseModalDescription>
          </div>
        )}
      </BaseModalHeader>
      {error && (
        <p className="break-words text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      <BaseModalFooter>
        <Button variant="outline" onClick={close} disabled={Boolean(busy)}>
          {cancelText}
        </Button>
        <Button variant={variant} loading={Boolean(busy)} onClick={confirm}>
          {busy || confirmText}
        </Button>
      </BaseModalFooter>
    </BaseModal>
  )
}
