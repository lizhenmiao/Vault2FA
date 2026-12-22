import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, LockKeyhole } from 'lucide-react'
import { Brand } from '@/components/Brand'
import { RecoveryConfirmation } from '@/components/RecoveryConfirmation'
import { Button } from '@/components/ui/Button'
import { Label } from '@/components/ui/Label'
import { Input } from '@/components/ui/Input'
import { PasswordField } from '@/components/ui/PasswordField'
import { usePendingAction } from '@/hooks/usePendingAction'
import { message, useVault } from '@/hooks/useVault'
import { api, ApiError, type Policy } from '@/sync/api'
import { prepareSignIn, type AccessMode, type PreparedAccess } from '@/sync/access'

type Mode = AccessMode | 'unlock'
const titles = {
  login: '登录',
  register: '创建账号',
  unlock: '解锁保险库',
  recover: '重置主密码',
}

/** 离线解锁不依赖注册策略。 */
export function AuthPage() {
  const { user, status, logout, unlock } = useVault()
  const home = user ? 'unlock' : 'login'
  const [mode, setMode] = useState<Mode>(home)
  const [email, setEmail] = useState(user?.email ?? '')
  const [policy, setPolicy] = useState<Policy>()
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState('')
  const { busy, perform: run } = usePendingAction()
  const [pending, setPending] = useState<{ code: string; finish: () => Promise<void> }>()
  const creating = mode === 'register'
  const resetting = mode === 'recover'
  const setting = creating || resetting
  const locked = mode === 'unlock'
  useEffect(() => {
    if (user) return
    let active = true
    api<Policy>('policy')
      .then((value) => {
        if (!active) return
        setPolicy(value)
        if (value.setup && !user) setMode('register')
      })
      .catch((e) => {
        if (active && !user) setError(message(e))
      })
    return () => {
      active = false
    }
  }, [user, retry])
  function change(next: Mode) {
    setPending(undefined)
    setError('')
    setMode(next)
  }
  function perform(action: () => Promise<void>) {
    void run('处理中…', async () => {
      setError('')
      try {
        await action()
      } catch (e) {
        setError(message(e))
      }
    })
  }
  async function finish(prepared: PreparedAccess, master: string) {
    const signedIn = await prepared.submit().catch((err: unknown) => {
      if (mode !== 'login' && (!(err instanceof ApiError) || err.status >= 500)) {
        throw Error('未能确认是否保存成功。请保留恢复码，联网刷新后先尝试用主密码登录。')
      }
      throw err
    })
    setPending(undefined)
    try {
      await unlock(master, signedIn)
    } catch {
      setError('账号认证已完成，保险库暂未打开。请刷新页面后用主密码解锁。')
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const master = String(form.get('master') ?? '')
    perform(async () => {
      if (mode === 'unlock') return unlock(master)
      const { scope } = policy ?? (await api<Policy>('policy'))
      const prepared = await prepareSignIn(
        mode,
        { email: email.trim().toLowerCase(), scope },
        master,
        form,
      )
      if (prepared.code) setPending({ code: prepared.code, finish: () => finish(prepared, master) })
      else await finish(prepared, master)
    })
  }
  function link(target: Mode, label: string) {
    return (
      <Button variant="link" type="button" disabled={!!busy} onClick={() => change(target)}>
        {target === home && <ArrowLeft aria-hidden />}
        {label}
      </Button>
    )
  }
  return (
    <main className="gate">
      <section className="gatePanel">
        <Brand />
        {pending ? (
          <RecoveryConfirmation
            code={pending.code}
            busy={!!busy}
            confirm={creating ? '确认并完成注册' : '确认并完成重置'}
            onConfirm={() => perform(pending.finish)}
            onCancel={() => change(mode)}
          />
        ) : (
          <form key={mode} onSubmit={submit}>
            <h1>{titles[mode]}</h1>
            {creating && (
              <p>
                {policy?.setup ? '首次使用，请用初始化口令创建管理员账号。' : ''}
                邮箱注册后不可修改。主密码用于登录和解锁。
              </p>
            )}
            {resetting && <p>恢复后原恢复码和旧会话将失效，请保存新恢复码。</p>}
            {user ? (
              <p className="line">
                <LockKeyhole size={16} />
                <span className="min-w-0">{user.email}</span>
              </p>
            ) : (
              <Label>
                邮箱
                <Input
                  name="email"
                  type="email"
                  placeholder="name@example.com"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  autoComplete="username"
                  autoFocus={!email}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  readOnly={!!busy}
                />
              </Label>
            )}
            {creating && (policy?.setup || policy?.mode === 'invite') && (
              <PasswordField name="invite" label={policy.setup ? '初始化口令' : '邀请码'} />
            )}
            {resetting && (
              <PasswordField name="recovery" label="恢复码" placeholder="XXXX-XXXX-XXXX-XXXX" />
            )}
            <PasswordField
              name="master"
              label={resetting ? '新主密码' : '主密码'}
              autoFocus={locked}
              minLength={setting ? 10 : 1}
              autoComplete={setting ? 'new-password' : 'current-password'}
              placeholder={
                setting ? '至少 10 个字符' : locked ? '输入主密码解锁' : '输入保险库主密码'
              }
            />
            {setting && (
              <PasswordField name="confirm" label="确认主密码" autoComplete="new-password" />
            )}
            <Button variant="primary" loading={!!busy}>
              {busy || titles[mode]}
              {!busy && <ArrowRight size={17} />}
            </Button>
            <div className="spread authLinks">
              {mode === home ? (
                <>
                  {link('recover', '忘记主密码？')}
                  {user ? (
                    <Button
                      variant="danger"
                      type="button"
                      disabled={!!busy}
                      onClick={() => perform(() => logout())}
                    >
                      退出登录
                    </Button>
                  ) : (
                    policy && policy.mode !== 'closed' && link('register', '注册新账号')
                  )}
                </>
              ) : (
                !policy?.setup && link(home, user ? '返回解锁' : '返回登录')
              )}
            </div>
          </form>
        )}
        {(error || status) && <p role="alert">{error || status}</p>}
        {!policy && error && !user && (
          <Button
            variant="link"
            type="button"
            onClick={() => {
              setError('')
              setRetry(retry + 1)
            }}
          >
            重新加载
          </Button>
        )}
      </section>
    </main>
  )
}
