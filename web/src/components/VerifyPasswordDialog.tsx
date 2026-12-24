import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useVault } from '@/hooks/useVault'
import { BaseModal, BaseModalHeader, BaseModalTitle, BaseModalFooter } from './ui/BaseModal'
import { Input } from './ui/Input'
import { Label } from './ui/Label'
import { Button } from './ui/Button'

/** 单用户保险库在展示账户密钥或二维码前重新验证登录密码。 */
export function VerifyPasswordDialog({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const { verifyPassword } = useVault()
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [verified, setVerified] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    const form = event.currentTarget
    const password = String(new FormData(form).get('password') ?? '')
    form.reset()
    try {
      await verifyPassword(password)
      if (form.isConnected) setVerified(true)
    } catch {
      setError('无法解锁保险库，请核对密码并重试')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  if (verified) return children
  return (
    <BaseModal open onClose={onClose}>
      <BaseModalHeader><BaseModalTitle>验证登录密码</BaseModalTitle></BaseModalHeader>
      <form onSubmit={submit} autoComplete="off">
        <Label htmlFor="verify-password">登录密码</Label>
        <Input id="verify-password" type="password" name="password" required autoComplete="off" />
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <BaseModalFooter>
          <Button type="button" variant="outline" onClick={onClose}>取消</Button>
          <Button type="submit" disabled={busy}>{busy ? '验证中…' : '验证'}</Button>
        </BaseModalFooter>
      </form>
    </BaseModal>
  )
}
