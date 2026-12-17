import { Button } from '@/components/ui/Button'
import { Label } from '@/components/ui/Label'
import { Input, Checkbox } from '@/components/ui/Input'
import { useEffect, useState, type FormEvent } from 'react'
import { usePendingAction } from '@/hooks/usePendingAction'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { Brand } from '@/components/Brand'
import { api, type User, type Policy } from '@/sync/api'
import { message, useVault } from '@/hooks/useVault'
import { makeHeader, openHeader, type Snapshot } from '@/crypto/records'

type Mode = 'login' | 'register' | 'unlock' | 'recover'
const titles = { login: '登录', register: '创建账号', unlock: '解锁保险库', recover: '重置主密码' }

/** 登录和解密分成两步，恢复码只在当前页面内存中显示。 */
export function AuthPage() {
  const { user, status, connect, logout, unlock, request, rewrap } = useVault()
  const [mode, setMode] = useState<Mode>(user ? 'unlock' : 'login')
  const [policy, setPolicy] = useState<Policy>()
  const [error, setError] = useState('')
  const { busy, perform: run } = usePendingAction()
  const [pending, setPending] = useState<{ code: string; finish: () => Promise<void> }>()
  const creating = mode === 'register',
    recovering = mode === 'recover'
  useEffect(() => {
    if (!user)
      api<Policy>('policy')
        .then((p) => {
          setPolicy(p)
          if (p.setup) setMode('register')
        })
        .catch((e) => setError(message(e)))
  }, [user])
  function change(next: Mode) {
    setError('')
    setMode(next)
  }
  function perform(action: () => Promise<void>) {
    return run('处理中…', async () => {
      setError('')
      try {
        await action()
      } catch (e) {
        setError(message(e))
      }
    })
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const field = (k: string) => String(form.get(k) ?? '')
    const email = field('email').trim(),
      password = field('password'),
      master = field('master')
    void perform(async () => {
      if (mode === 'login') {
        connect(await api<User>('login', 'POST', { email, password }))
        return
      }
      if (mode === 'unlock') {
        await unlock(master)
        return
      }
      if (master !== field('confirm')) throw Error('两次主密码输入不一致')
      if (creating && master === password) throw Error('请为保险库设置不同于登录密码的主密码')
      const prev = recovering ? await request<Snapshot>('vault?after=0') : null
      const oldKey = prev ? await openHeader(prev.header, field('recovery'), true) : undefined
      const { header, code, key } = await makeHeader(master, oldKey)
      key.fill(0)
      const invite = field('invite').trim()
      setPending({
        code,
        finish: async () => {
          if (prev) {
            await rewrap(prev, header)
            setPending(undefined)
            change('unlock')
          } else connect(await api<User>('register', 'POST', { email, password, invite, header }))
        },
      })
    })
  }
  return (
    <main className="gate">
      <section className="gatePanel">
        <Brand />
        {pending ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void perform(pending.finish)
            }}
          >
            <h1>保存恢复码</h1>
            <p>主密码遗失后，需要这组恢复码才能重置。请将它保存在其他安全位置，仅显示一次。</p>
            <output className="recovery">{pending.code}</output>
            <Label className="line">
              <Checkbox required />
              我已保存恢复码
            </Label>
            <Button variant="primary" loading={Boolean(busy)}>
              {busy || (creating ? '确认并完成注册' : '确认并完成重置')}
            </Button>
            <Button
              variant="plain"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => {
                setPending(undefined)
                setError('')
              }}
            >
              返回修改
            </Button>
          </form>
        ) : (
          <form key={mode} onSubmit={submit}>
            <h1>{titles[mode]}</h1>
            {user ? (
              <p className="line">
                <LockKeyhole size={16} />
                {user.email}
              </p>
            ) : (
              <>
                {creating && policy?.setup && (
                  <p>首次使用，请用部署时设置的初始化口令创建管理员账号。</p>
                )}
                <Label>
                  邮箱
                  <Input name="email" type="email" required autoComplete="username" autoFocus />
                </Label>
                <Label>
                  登录密码
                  <Input
                    name="password"
                    type="password"
                    required
                    minLength={creating ? 10 : 1}
                    placeholder={creating ? '至少 10 个字符' : ''}
                    autoComplete={creating ? 'new-password' : 'current-password'}
                  />
                </Label>
                {creating && (policy?.setup || policy?.mode === 'invite') && (
                  <Label>
                    {policy.setup ? '初始化口令' : '邀请码'}
                    <Input name="invite" type="password" required autoComplete="off" />
                  </Label>
                )}
              </>
            )}
            {recovering && (
              <Label>
                恢复码
                <Input
                  name="recovery"
                  required
                  autoComplete="off"
                  placeholder="XXXX-XXXX-XXXX-XXXX"
                />
              </Label>
            )}
            {mode !== 'login' && (
              <Label>
                {recovering ? '新主密码' : '主密码'}
                <Input
                  name="master"
                  type="password"
                  autoFocus={mode === 'unlock'}
                  required
                  minLength={mode === 'unlock' ? 1 : 10}
                  autoComplete="off"
                  placeholder={
                    mode === 'unlock' ? '输入主密码解锁' : '至少 10 个字符，仅在本机解密'
                  }
                />
              </Label>
            )}
            {(creating || recovering) && (
              <Label>
                确认主密码
                <Input name="confirm" type="password" autoComplete="off" required />
              </Label>
            )}
            <Button variant="primary" loading={Boolean(busy)}>
              {busy || titles[mode]}
              {!busy && <ArrowRight size={17} />}
            </Button>
            <div className="spread">
              {user ? (
                <>
                  <Button
                    variant="link"
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => change(recovering ? 'unlock' : 'recover')}
                  >
                    {recovering ? '返回解锁' : '忘记主密码'}
                  </Button>
                  <Button
                    variant="link"
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void perform(() => logout())}
                  >
                    退出登录
                  </Button>
                </>
              ) : (
                policy?.mode !== 'closed' && (
                  <Button
                    variant="link"
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => change(creating ? 'login' : 'register')}
                  >
                    {creating ? '已有账号，去登录' : '注册新账号'}
                  </Button>
                )
              )}
            </div>
          </form>
        )}
        {(error || status) && <p role="alert">{error || status}</p>}
      </section>
    </main>
  )
}
