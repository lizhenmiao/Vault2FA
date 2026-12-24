import { useState } from 'react'
import { Eye, EyeOff, Copy } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Label } from '@/components/ui/Label'
import {
  BaseModal,
  BaseModalHeader,
  BaseModalTitle,
  BaseModalDescription,
  BaseModalFooter,
} from '@/components/ui/BaseModal'
import { useVault } from '@/hooks/useVault'
import { isValidBase32Secret } from '@/totp'
import type { Account } from '@/totp/types'

interface EditAccountDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  account: Account
}

export function EditAccountDialog({
  open,
  onOpenChange,
  account,
}: EditAccountDialogProps) {
  const { updateAccount } = useVault()
  const [issuer, setIssuer] = useState(account.issuer)
  const [label, setLabel] = useState(account.label)
  const [secret, setSecret] = useState(account.secret)
  const [visible, setVisible] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(secret)
      setFeedback('已复制，请注意剪贴板安全')
    } catch {
      setFeedback('复制失败，请检查剪贴板权限')
    }
  }

  const handleClose = () => onOpenChange(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    setError('')
    setIsLoading(true)

    try {
      if (!issuer.trim() || !secret.trim()) {
        throw new Error('发行方和密钥为必填项')
      }

      const cleanSecret = secret.trim().toUpperCase().replace(/\s+/g, '')
      if (!isValidBase32Secret(cleanSecret)) {
        throw new Error('密钥格式错误（需要 Base32 编码，至少 16 个字符）')
      }

      await updateAccount(account.id, {
        issuer: issuer.trim(),
        label: label.trim() || issuer.trim(),
        secret: cleanSecret,
      })

      handleClose()
    } catch (error) {
      setError(error instanceof Error ? error.message : '更新失败')
    } finally {
      setIsLoading(false)
    }
  }


  return (
    <BaseModal open={open} onClose={handleClose}>
      <BaseModalHeader>
        <BaseModalTitle>编辑账户</BaseModalTitle>
        <BaseModalDescription>修改账户的发行方、标签或密钥</BaseModalDescription>
      </BaseModalHeader>

      <form onSubmit={handleSubmit}>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="edit-issuer">
              发行方 <span className="text-destructive">*</span>
            </Label>
            <Input
              id="edit-issuer"
              placeholder="GitHub"
              value={issuer}
              onChange={(e) => setIssuer(e.target.value)}
              disabled={isLoading}
              autoFocus
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-label">标签（可选）</Label>
            <Input
              id="edit-label"
              placeholder="user@example.com"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              disabled={isLoading}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-secret">
              密钥 <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <Input
                id="edit-secret" type={visible ? 'text' : 'password'}
                autoComplete="off" spellCheck={false} value={secret}
                onChange={(event) => { setSecret(event.target.value); setFeedback('') }}
                disabled={isLoading}
                className="font-mono pr-20"
              />
              <div className="absolute right-0 top-0 flex">
                {visible && (
                  <Button type="button" size="icon" variant="ghost" aria-label="复制密钥"
                    disabled={!secret} onClick={copySecret}><Copy /></Button>
                )}
                <Button type="button" size="icon" variant="ghost"
                  aria-label={visible ? '隐藏密钥' : '显示密钥'}
                  onClick={() => { setVisible(!visible); setFeedback('') }}>
                  {visible ? <EyeOff /> : <Eye />}
                </Button>
              </div>
            </div>
            {feedback && <small role="status">{feedback}</small>}
          </div>
        </div>

        {/* 错误提示 */}
        {error && (
          <div className="mt-4 text-sm text-destructive bg-destructive/10 px-3 py-2 rounded-md">
              {error}
            </div>
          )}

          {/* 底部按钮 */}
          <BaseModalFooter>
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={isLoading}
            >
              取消
            </Button>
            <Button type="submit" disabled={isLoading}>
              {isLoading ? '保存中...' : '保存'}
            </Button>
          </BaseModalFooter>
        </form>
    </BaseModal>
  )
}
