import { DomainSettings, type DomainRule } from '@/components/DomainSettings'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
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
  lastLoginAt: string | null
}

const REGISTRATION_OPTIONS = [
  { value: 'invite', label: '仅限邀请' },
  { value: 'open', label: '开放注册' },
  { value: 'closed', label: '关闭注册' },
] as const

/** 在设置分区管理注册策略、邀请码及普通用户的登录状态。 */
export function UserManagementPage() {
  const { request } = useVault()
  const { busy, pending, perform, notify, error } = useSettingsAction()
  const [domains, setDomains] = useState<DomainRule>()
  const [target, setTarget] = useState<{ user: PlatformUser; disable: boolean }>()
  const [users, setUsers] = useState<PlatformUser[]>()
  const [policy, setPolicy] = useState<Policy>()
  const [inviteCode, setInviteCode] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const load = useEffectEvent(() =>
    Promise.all([
      request<PlatformUser[]>('admin/users'),
      request<Policy>('policy'),
      request<DomainRule>('admin/domains'),
    ]),
  )

  useEffect(() => {
    let active = true
    void load()
      .then(([nextUsers, nextPolicy, nextDomains]) => {
        if (!active) return
        setUsers(nextUsers)
        setDomains(nextDomains)
        setPolicy(nextPolicy)
      })
      .catch((error) => {
        if (active) setLoadError('无法加载平台管理信息。' + message(error))
      })
    return () => {
      active = false
    }
  }, [loadAttempt])

  async function setDisabled(user: PlatformUser, disabled: boolean) {
    await request('admin/users/' + user.id, 'PUT', { disabled })
    setUsers((list) => list?.map((item) => item.id === user.id ? { ...item, disabled } : item))
  }

  return (
    <>
      {error && <p role="alert">{error}</p>}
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
                  void perform(
                    async () => {
                      await request('admin/policy', 'PUT', { mode })
                      setPolicy({ ...policy, mode })
                      setInviteCode('')
                    },
                    '注册策略已设为' + label,
                    'policy',
                  )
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
                    void perform(
                      async () => {
                        setInviteCode(await request<string>('admin/invite', 'POST'))
                      },
                      '一次性邀请码已生成',
                      'invite',
                    )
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
      {domains && <DomainSettings initial={domains} />}
      {target && (
        <ConfirmDialog
          open
          variant="destructive"
          title={target.disable ? '停用账号并撤销会话？' : '撤销全部会话？'}
          description={
            '将退出 ' + target.user.email + ' 的所有设备。' +
            (target.disable ? '重新启用前，该用户无法登录、恢复或同步。' : '该用户仍可重新登录。') +
            '离线副本不会被擦除。'
          }
          confirmText={target.disable ? '确认停用' : '确认撤销'}
          onOpenChange={() => setTarget(undefined)}
          onConfirm={async () => {
            if (target.disable) {
              await setDisabled(target.user, true)
              notify('账号已停用，登录会话已撤销')
              return
            }
            await request('admin/users/' + target.user.id + '/sessions', 'DELETE')
            notify('已撤销该账号的全部会话')
          }}
        />
      )}
      {users && (
        <section aria-label="用户列表">
          <h2>用户</h2>
          {users.length === 0 && <p>当前没有可管理的用户。</p>}
          <ul className="platformUsers">
            {users.map((user) => (
              <li key={user.id}>
                <div className="platformUserIdentity">
                  <strong>{user.email}</strong>
                  <span className="statusBadge" data-muted={user.disabled} data-admin={user.admin}>
                    {user.admin ? '管理员' : user.disabled ? '已停用' : '已启用'}
                  </span>
                  <p>
                    最后登录 ·{' '}
                    {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : '暂无记录'}
                  </p>
                </div>
                {!user.admin && (
                  <div className="line userActions">
                    {!user.disabled && (
                      <Button variant="ghost" disabled={busy} onClick={() => setTarget({ user, disable: false })}>
                        撤销全部会话
                      </Button>
                    )}
                    <Button
                      variant={user.disabled ? 'secondary' : 'danger'}
                      disabled={busy}
                      loading={pending === user.id}
                      onClick={() => {
                        if (user.disabled) void perform(() => setDisabled(user, false), '账号已启用', user.id)
                        else setTarget({ user, disable: true })
                      }}
                    >
                      {pending === user.id ? '处理中…' : user.disabled ? '启用' : '停用并撤销会话'}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
