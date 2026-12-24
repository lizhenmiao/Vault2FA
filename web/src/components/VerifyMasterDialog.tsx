import { useState, type FormEvent } from 'react'
import { verifyMaster } from '@/crypto/access'
import { message, useVault } from '@/hooks/useVault'
import { usePendingAction } from '@/hooks/usePendingAction'
import { BaseModal } from './ui/BaseModal'
import { Button } from './ui/Button'
import { PasswordField } from './ui/PasswordField'

interface Props {
  purpose: string
  onClose: () => void
  onVerified: () => void
}

/** 验证只对当前弹窗有效，不缓存密码或跨操作复用授权。 */
export function VerifyMasterDialog({ purpose, onClose, onVerified }: Props) {
  const { getSnapshot } = useVault()
  const { busy, perform } = usePendingAction()
  const [error, setError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    void perform('验证中…', async () => {
      setError('')
      const header = getSnapshot()?.header
      if (!header) return setError('请重新解锁保险库')
      const password = String(new FormData(form).get('master') ?? '')
      form.reset()
      try {
        await verifyMaster(header, password)
        if (!form.isConnected) return
        if (getSnapshot()?.header.master.ct !== header.master.ct) {
          return setError('主密码已更改，请重新解锁保险库')
        }
        onVerified()
      } catch (cause) {
        setError(message(cause))
        form.querySelector('input')?.focus()
      }
    })
  }

  return (
    <BaseModal
      open compact title="验证主密码" description={purpose + '前，请输入当前主密码。仅在本机验证。'}
      onClose={onClose} onSubmit={submit} autoComplete="off" busy={Boolean(busy)} error={error}
      footer={
        <>
          <Button variant="secondary" type="button" disabled={Boolean(busy)} onClick={onClose}>取消</Button>
          <Button type="submit" loading={Boolean(busy)}>{busy || '验证'}</Button>
        </>
      }
    >
      <div className="fields">
        <PasswordField label="主密码" name="master" autoFocus />
      </div>
    </BaseModal>
  )
}
