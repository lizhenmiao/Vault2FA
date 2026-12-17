import { useState } from 'react'
import { usePendingAction } from '@/hooks/usePendingAction'
import { Button } from '@/components/ui/Button'
import {
  BaseModal,
  BaseModalHeader,
  BaseModalTitle,
  BaseModalDescription,
  BaseModalFooter,
} from '@/components/ui/BaseModal'
import { message, useVault } from '@/hooks/useVault'
import type { Account } from '@/totp/types'
import { AlertTriangle } from 'lucide-react'

interface DeleteAccountDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  account: Account | null
}

export function DeleteAccountDialog({ open, onOpenChange, account }: DeleteAccountDialogProps) {
  const { deleteAccount } = useVault()
  const { busy, perform } = usePendingAction()
  const [error, setError] = useState('')

  const handleClose = () => {
    if (busy) return
    setError('')
    onOpenChange(false)
  }

  const handleDelete = () => {
    if (!account) return
    void perform('删除中…', async () => {
      setError('')
      try {
        await deleteAccount(account.id)
        onOpenChange(false)
      } catch (error) {
        setError(message(error))
      }
    })
  }

  if (!account) return null

  return (
    <BaseModal open={open} closing={!open} onClose={handleClose} hideCloseButton={Boolean(busy)}>
      <BaseModalHeader>
        <BaseModalTitle className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-destructive" />
          删除账户
        </BaseModalTitle>
        <BaseModalDescription>删除后可在回收站恢复</BaseModalDescription>
      </BaseModalHeader>

      <div className="py-4">
        <p className="text-sm text-muted-foreground mb-3">确定要删除以下账户吗？</p>
        <div className="bg-muted p-3 rounded-md">
          <div className="font-medium">{account.issuer}</div>
          <div className="text-sm text-muted-foreground">{account.label}</div>
        </div>
      </div>

      {error && (
        <div className="text-sm text-destructive bg-destructive/10 px-3 py-2 rounded-md" role="alert">{error}</div>
      )}

      <BaseModalFooter>
        <Button type="button" variant="outline" onClick={handleClose} disabled={Boolean(busy)}>
          取消
        </Button>
        <Button type="button" variant="destructive" onClick={handleDelete} loading={Boolean(busy)}>
          {busy || '删除'}
        </Button>
      </BaseModalFooter>
    </BaseModal>
  )
}
