import { useEffect, useEffectEvent, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Label } from '@/components/ui/Label'
import { Select } from '@/components/ui/Select'
import { useSettingsAction } from '@/hooks/useSettingsAction'
import { message, useVault } from '@/hooks/useVault'
import type { Policy } from '@/sync/api'

interface PlatformUser {
  id: string
  email: string
  admin: boolean
  disabled: boolean
}

const REGISTRATION_OPTIONS = [
  { value: 'invite', label: '仅限邀请' },
  { value: 'open', label: '开放注册' },
  { value: 'closed', label: '关闭注册' },
] as const

/** 在设置分区管理注册策略、邀请码及普通用户的登录状态。 */
export function UserManagementPage() {
  const { request } = useVault()
  const { busy, pending, perform, toast } = useSettingsAction()
  const [users, setUsers] = useState<PlatformUser[]>()
  const [policy, setPolicy] = useState<Policy>()
  const [inviteCode, setInviteCode] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const load = useEffectEvent(() =>
    Promise.all([request<PlatformUser[]>('admin/users'), request<Policy>('policy')]),
  )

  useEffect(() => {
    let active = true
    void load()
      .then(([nextUsers, nextPolicy]) => {
        if (!active) return
        setUsers(nextUsers)
        setPolicy(nextPolicy)
      })
      .catch((error) => {
        if (active) setLoadError('无法加载平台管理信息。' + message(error))
      })
    return () => {
      active = false
    }
  }, [loadAttempt])

  return (
    <>
      {toast}
      <section aria-label="注册设置">
        <h2>注册设置</h2>
        {loadError ? (
          <div className="line" role="alert">
            {loadError}
            <Button
              variant="link"
              onClick={() => {
                setLoadError('')
                setLoadAttempt((attempt) => attempt + 1)
              }}
            >
              重新加载
            </Button>
          </div>
        ) : !policy ? (
          <p role="status">正在加载注册策略和用户…</p>
        ) : (
          <>
            <Label className="spread">
              注册策略
              <Select
                label="注册策略"
                options={REGISTRATION_OPTIONS}
                disabled={busy}
                value={policy.mode}
                onChange={(mode, label) =>
                  void perform(async () => {
                    await request('admin/policy', 'PUT', { mode })
                    setPolicy({ ...policy, mode })
                    setInviteCode('')
                  }, '注册策略已设为' + label, 'policy')
                }
              />
            </Label>
            {pending === 'policy' && <p role="status">正在保存注册策略…</p>}
            {policy.mode === 'invite' && (
              <div className="registrationInvite">
                <Button
                  variant="secondary"
                  disabled={busy}
                  loading={pending === 'invite'}
                  onClick={() =>
                    void perform(async () => {
                      setInviteCode(await request<string>('admin/invite', 'POST'))
                    }, '一次性邀请码已生成', 'invite')
                  }
                >
                  {pending === 'invite' ? '生成中…' : '生成一次性邀请码'}
                </Button>
                {inviteCode && (
                  <Label>
                    一次性邀请码（7 天内有效）
                    <Input readOnly value={inviteCode} onFocus={(event) => event.target.select()} />
                  </Label>
                )}
              </div>
            )}
          </>
        )}
      </section>
      {users && (
        <section aria-label="用户列表">
          <h2>用户</h2>
          {users.length === 0 && <p>当前没有可管理的用户。</p>}
          <ul className="platformUsers">
            {users.map((user) => (
              <li key={user.id}>
                <div className="platformUserIdentity">
                  <strong>{user.email}</strong>
                  <p>{user.admin ? '管理员' : user.disabled ? '已停用' : '已启用'}</p>
                </div>
                {!user.admin && (
                  <Button
                    variant="link"
                    disabled={busy}
                    loading={pending === user.id}
                    onClick={() =>
                      void perform(
                        async () => {
                          const disabled = !user.disabled
                          await request('admin/users/' + user.id, 'PUT', { disabled })
                          setUsers((list) =>
                            list?.map((item) =>
                              item.id === user.id ? { ...item, disabled } : item,
                            ),
                          )
                        },
                        user.disabled ? '账号已启用' : '账号已停用，登录会话已撤销',
                        user.id,
                      )
                    }
                  >
                    {pending === user.id ? '处理中…' : user.disabled ? '启用' : '停用并撤销会话'}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
