import { useState, type FormEvent } from 'react'
import { KeyRound, LifeBuoy } from 'lucide-react'
import { SettingRow } from './SettingRow'
import { BaseModal } from './ui/BaseModal'
import { prepareChange, type AccessChange } from '@/crypto/access'
import { api, type Policy } from '@/sync/api'
import { useVault } from '@/hooks/useVault'
import { useSettingsAction } from '@/hooks/useSettingsAction'
import { PasswordField } from './ui/PasswordField'
import { Button } from './ui/Button'
import { RecoveryConfirmation } from './RecoveryConfirmation'

/** 主密码与恢复码分别更换，确认之前不写入服务器。 */
export function AccessSettings() {
  const { user, getSnapshot, changeAccess, lock } = useVault()
  const { busy, perform, error, setError } = useSettingsAction()
  const [action, setAction] = useState<'password' | 'recovery'>()
  const rotate = action === 'recovery'
  const [pending, setPending] = useState<{ code: string; payload: AccessChange }>()
  if (!user) return null
  if (user.needsUpgrade)
    return (
      <section>
        <h2>升级账号</h2>
        <p>升级后可使用主密码登录、修改主密码和换发恢复码。</p>
        <Button variant="secondary" onClick={lock}>
          锁定后前往升级
        </Button>
      </section>
    )
  const { email } = user
  function close() {
    setAction(undefined)
    setPending(undefined)
    setError('')
  }
  function save(action: () => Promise<void>) {
    void perform(
      action,
      rotate && !pending ? '' : rotate ? '恢复码已更换，旧恢复码已失效' : '主密码已更新',
    )
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    save(async () => {
      const snapshot = getSnapshot()
      if (!snapshot) throw Error('请先同步保险库')
      const next = rotate ? undefined : String(data.get('master') ?? '')
      if (!rotate && next !== data.get('confirm')) throw Error('两次新主密码输入不一致')
      const { scope } = await api<Policy>('policy')
      const { code, payload } = await prepareChange(
        { email, scope },
        snapshot,
        String(data.get('current') ?? ''),
        next,
      )
      if (code) {
        setPending({ code, payload })
        return
      }
      await changeAccess(payload)
      close()
    })
  }
  return (
    <section>
      <SettingRow icon={KeyRound} title="主密码" detail="用于登录账号和解锁保险库。">
        <Button variant="secondary" onClick={() => setAction('password')}>修改主密码</Button>
      </SettingRow>
      <SettingRow icon={LifeBuoy} title="恢复码" detail="忘记主密码时用它恢复账号。仅显示一次。">
        <Button variant="secondary" onClick={() => setAction('recovery')}>更换恢复码</Button>
      </SettingRow>
      {action && (
        <BaseModal
          open
          busy={busy}
          title={rotate ? '更换恢复码' : '修改主密码'}
          description={(rotate ? '确认后原恢复码失效，主密码不变。' : '修改后请用新主密码登录和解锁，恢复码保持有效。') + '其他设备将退出登录。'}
          onClose={close}
          onSubmit={pending ? undefined : submit}
          error={error}
          footer={!pending && (
            <>
              <Button variant="secondary" type="button" disabled={busy} onClick={close}>取消</Button>
              <Button variant="primary" type="submit" loading={busy}>
                {busy ? '处理中…' : rotate ? '生成新恢复码' : '保存新密码'}
              </Button>
            </>
          )}
        >
          {pending ? (
            <RecoveryConfirmation
              code={pending.code}
              busy={busy}
              confirm="确认更换恢复码"
              onCancel={() => {
                setPending(undefined)
                setError('')
              }}
              onConfirm={() => save(async () => {
                await changeAccess(pending.payload)
                close()
              })}
            />
          ) : (
            <div className="fields">
              <PasswordField name="current" label="当前主密码" autoComplete="current-password" />
              {!rotate && (
                <>
                  <PasswordField name="master" label="新主密码" autoComplete="new-password"
                    placeholder="至少 10 个字符" minLength={10} />
                  <PasswordField name="confirm" label="确认新主密码" autoComplete="new-password" />
                </>
              )}
            </div>
          )}
        </BaseModal>
      )}
    </section>
  )
}
