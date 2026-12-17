import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useVault } from '@/hooks/useVault'
import type { Account } from '@/totp/types'

interface DeleteAccountDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  account: Account | null
}

export function DeleteAccountDialog({ open, onOpenChange, account }: DeleteAccountDialogProps) {
  const { deleteAccount } = useVault()

  if (!account) return null

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="删除账户"
      description="删除后可在回收站恢复。"
      confirmText="删除"
      pendingText="删除中…"
      variant="destructive"
      onConfirm={() => deleteAccount(account.id)}
    >
      <div className="rounded-md bg-muted p-3 break-words">
        <div className="font-medium">{account.issuer}</div>
        <div className="text-sm text-muted-foreground">{account.label}</div>
      </div>
    </ConfirmDialog>
  )
}
