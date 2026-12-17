import { Button } from '@/components/ui/Button'
import { Label } from '@/components/ui/Label'
import { Input } from '@/components/ui/Input'
import { useEffect, useEffectEvent, useState } from 'react'
import { message, useVault } from '@/hooks/useVault'
import { useOverlay } from '@/hooks/useOverlay'
import { useSettingsAction } from '@/hooks/useSettingsAction'
import { Select } from '@/components/ui/Select'
import { downloadBackup } from '@/storage/backup'
import { Transfer } from '@/components/Transfer'
import { applyTheme } from '@/utils/theme'

interface Device {
  id: string
  name: string
  expires: string
  current: boolean
}
const themes = [
  { value: 'auto', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
]
const timeouts = [1, 2, 5, 10, 15, 30, 60].map((n) => ({ value: String(n), label: n + ' 分钟' }))

/** 本机偏好写入成功后再切换显示，远端设置只在服务端确认后更新。 */
export function SettingsPage() {
  const { user, logout, minutes, setTimeoutMinutes, request, getSnapshot, sync, status } =
    useVault()
  const [mode, setMode] = useState(() => localStorage.getItem('theme') ?? 'auto')
  const [devices, setDevices] = useState<Device[]>()
  const transfer = useOverlay<boolean>()
  const { toast, notify, busy, pending, perform } = useSettingsAction()
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const fetchDevices = useEffectEvent(() => request<Device[]>('devices'))
  function savePreference(save: () => void, success: string) {
    try {
      save()
      notify(success)
    } catch {
      notify('设置未保存，请检查浏览器的本地存储权限和可用空间', true)
    }
  }
  useEffect(() => {
    let active = true
    void fetchDevices()
      .then((sessions) => {
        if (active) setDevices(sessions)
      })
      .catch((e) => {
        if (active) setLoadError('设备信息加载失败，' + message(e))
      })
    return () => {
      active = false
    }
  }, [user?.id, attempt])
  return (
    <>
      {toast}
      {status && (
        <div className="feedback" role="status">
          {status}
        </div>
      )}
      <section>
        <h2>使用偏好</h2>
        <Label className="spread">
          外观
          <Select
            label="外观"
            options={themes}
            value={mode}
            onChange={(next, label) =>
              savePreference(() => {
                localStorage.setItem('theme', next)
                applyTheme()
                setMode(next)
              }, '外观已切换为' + label)
            }
          />
        </Label>
        <Label className="spread">
          自动锁定
          <Select
            label="自动锁定"
            value={String(minutes)}
            options={timeouts}
            onChange={(next, label) =>
              savePreference(() => setTimeoutMinutes(Number(next)), '自动锁定已设为 ' + label)
            }
          />
        </Label>
      </section>
      <section>
        <h2>数据与同步</h2>
        <p>备份包含所有账户、文件夹和回收站。请单独保存对应的主密码或恢复码。</p>
        <div className="line">
          <Button variant="secondary" onClick={() => transfer.show(true)}>
            导入备份
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              const snapshot = getSnapshot()
              if (!snapshot) return notify('请先解锁保险库再导出', true)
              try {
                downloadBackup(snapshot)
                notify('已发起加密备份下载')
              } catch {
                notify('无法导出备份，请检查浏览器下载权限', true)
              }
            }}
          >
            导出本机加密备份
          </Button>
          <Button variant="link" disabled={busy} loading={pending === 'sync'} onClick={() => void perform(sync, '同步完成', 'sync')}>
            {pending === 'sync' ? '正在同步…' : '立即同步'}
          </Button>
        </div>
      </section>
      <section>
        <h2>已登录设备</h2>
        <p>撤销会话会停止该设备同步，无法远程擦除离线副本。</p>
        {loadError ? (
          <div className="line" role="alert">
            {loadError}
            <Button
              variant="link"
              onClick={() => {
                setLoadError('')
                setAttempt((n) => n + 1)
              }}
            >
              重新加载
            </Button>
          </div>
        ) : !devices ? (
          <p role="status">正在加载设备信息…</p>
        ) : null}
        {devices?.map((d) => (
          <div className="spread" key={d.id}>
            <small>
              {d.name} · {new Date(d.expires).toLocaleDateString()} 到期
            </small>
            {d.current ? (
              '本机'
            ) : (
              <Button
                variant="link"
                disabled={busy}
                loading={pending === d.id}
                onClick={() =>
                  void perform(async () => {
                    await request('devices/' + d.id, 'DELETE')
                    setDevices((list) => list?.filter((device) => device.id !== d.id))
                  }, '已撤销该设备的登录会话', d.id)
                }
              >
                {pending === d.id ? '撤销中…' : '撤销'}
              </Button>
            )}
          </div>
        ))}
        <div className="line">
          <Button variant="secondary" disabled={busy} loading={pending === 'logout'} onClick={() => void perform(() => logout(), '', 'logout')}>
            {pending === 'logout' ? '正在退出…' : '退出登录'}
          </Button>
          <Button variant="link" disabled={busy} loading={pending === 'logout-all'} onClick={() => void perform(() => logout(true), '', 'logout-all')}>
            {pending === 'logout-all' ? '正在退出…' : '退出所有设备'}
          </Button>
        </div>
      </section>
      <section>
        <h2>修改登录密码</h2>
        <p>其他设备将退出登录。重置主密码请锁定后使用恢复码。</p>
        <form
          className="fields"
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget
            const data = new FormData(form)
            void perform(async () => {
              await request('password', 'POST', {
                old: data.get('old'),
                password: data.get('password'),
              })
              form.reset()
              setDevices((list) => list?.filter((device) => device.current))
            }, '登录密码已更新', 'password')
          }}
        >
          <Input
            required
            name="old"
            aria-label="当前登录密码"
            type="password"
            autoComplete="current-password"
            placeholder="当前登录密码"
          />
          <Input
            required
            minLength={10}
            name="password"
            aria-label="新登录密码"
            type="password"
            autoComplete="new-password"
            placeholder="新登录密码，至少 10 个字符"
          />
          <Button variant="secondary" disabled={busy} loading={pending === 'password'}>
            {pending === 'password' ? '保存中…' : '保存新密码'}
          </Button>
        </form>
      </section>
      {transfer.value && (
        <Transfer
          key={transfer.key}
          open={transfer.open}
          close={(n) => {
            transfer.close()
            if (n !== undefined) notify('已导入 ' + n + ' 个账户')
          }}
        />
      )}
    </>
  )
}
