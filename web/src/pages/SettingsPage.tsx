import { useEffect, useEffectEvent, useState } from 'react'
import { BadgeCheck, Clock3, Copy, Download, Grid2X2, KeyRound, LogOut, Mail, Monitor, Moon, RefreshCw, Sun, Upload } from 'lucide-react'
import { AccessSettings } from '@/components/AccessSettings'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { SettingRow } from '@/components/SettingRow'
import { message, useVault } from '@/hooks/useVault'
import { useOverlay } from '@/hooks/useOverlay'
import { useSettingsAction, useSettingsNotice } from '@/hooks/useSettingsAction'
import { Select } from '@/components/ui/Select'
import { downloadBackup } from '@/storage/backup'
import { Transfer } from '@/components/Transfer'
import { applyTheme } from '@/utils/theme'
import { readLayout, saveLayout } from '@/utils/layout'

interface Device {
  id: string
  name: string
  expires: string
  current: boolean
}
const THEMES = [
  { value: 'auto', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
]
const TIMEOUTS = [1, 2, 5, 10, 15, 30, 60].map((n) => ({ value: String(n), label: n + ' 分钟' }))
const LAYOUTS = [{ value: 'grid', label: '网格' }, { value: 'list', label: '列表' }] as const

/** 账号标识仅供查看和复制，不做可编辑输入框。 */
export function AccountSettings() {
  const { user } = useVault()
  const notify = useSettingsNotice()
  if (!user) return null
  const { email, admin, needsUpgrade } = user
  return (
    <section>
      <div className="profileSummary">
        <span aria-hidden>{email[0]?.toUpperCase()}</span>
        <div className="min-w-0">
          <strong>{email}</strong>
          <p>{admin ? '管理员' : '普通用户'}</p>
        </div>
        <Button variant="icon" aria-label="复制邮箱" title="复制邮箱" onClick={async () => {
          try {
            await navigator.clipboard.writeText(email)
            notify('邮箱已复制')
          } catch {
            notify('复制失败，请选中邮箱手动复制', true)
          }
        }}><Copy aria-hidden /></Button>
      </div>
      <SettingRow icon={Mail} title="登录邮箱" detail="账号创建后，登录邮箱不可修改。" />
      <SettingRow icon={BadgeCheck} title="账号权限" detail={admin ? '可管理用户、注册策略和服务图标。' : '仅可管理自己的保险库和设置。'} />
      <SettingRow icon={KeyRound} title="登录方式" detail={needsUpgrade ? '双密码账号，请前往安全设置升级。' : '使用同一个主密码登录和解锁保险库。'} />
    </section>
  )
}

/** 本地写入失败时，保留已保存的选项和错误说明。 */
function usePreference() {
  const notify = useSettingsNotice()
  const [error, setError] = useState('')
  function save(action: () => void, success: string) {
    try {
      action()
      setError('')
      notify(success)
    } catch {
      const text = '设置未保存，请检查浏览器的本地存储权限和可用空间'
      setError(text)
      notify(text, true)
    }
  }
  return { save, feedback: error && <p role="alert">{error}</p> }
}

export function SecuritySettings() {
  const { minutes, setTimeoutMinutes } = useVault()
  const { save, feedback } = usePreference()
  return (
    <>
      <AccessSettings />
      <section>
        <SettingRow icon={Clock3} title="自动锁定" detail="本机闲置指定时间后锁定保险库。">
          <Select label="自动锁定" value={String(minutes)} options={TIMEOUTS}
            onChange={(next, label) => save(() => setTimeoutMinutes(Number(next)), '自动锁定已设为 ' + label)} />
        </SettingRow>
        {feedback}
      </section>
    </>
  )
}

export function AppearanceSettings() {
  const [mode, setMode] = useState(() => localStorage.getItem('theme') ?? 'auto')
  const [layout, setLayout] = useState(readLayout)
  const { save, feedback } = usePreference()
  return (
    <>
      <section>
        <h2>外观</h2>
        <div className="themeChoices" role="group" aria-label="外观">
          {THEMES.map(({ value, label, icon: Icon }) => (
            <Button key={value} variant="plain" className="themeChoice" aria-pressed={mode === value}
              onClick={() => save(() => {
                localStorage.setItem('theme', value)
                applyTheme()
                setMode(value)
              }, '外观已切换为' + label)}>
              <span className="themePreview" data-mode={value} aria-hidden><i /><i /><i /></span>
              <span><Icon aria-hidden />{label}</span>
            </Button>
          ))}
        </div>
        {feedback}
      </section>
      <section>
        <SettingRow icon={Grid2X2} title="账户视图" detail="与首页的视图切换同步，仅保存在此浏览器。">
          <Select label="账户视图" options={LAYOUTS} value={layout} onChange={(next, label) => save(() => {
            saveLayout(next)
            setLayout(next)
          }, '账户视图已切换为' + label)} />
        </SettingRow>
      </section>
    </>
  )
}

/** 每次进入时重新读取会话，反映改密或换发恢复码后的撤销结果。 */
export function DeviceSettings() {
  const { user, logout, request } = useVault()
  const [devices, setDevices] = useState<Device[]>()
  const [confirmExit, setConfirmExit] = useState(false)
  const { error, busy, pending, perform } = useSettingsAction()
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const fetchDevices = useEffectEvent(() => request<Device[]>('devices'))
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
      <section>
        <h2>已登录设备</h2>
        <p>撤销会话会停止该设备同步，无法远程擦除离线副本。</p>
        {loadError ? (
          <div className="line" role="alert">
            {loadError}
            <Button variant="link" onClick={() => {
              setLoadError('')
              setAttempt((n) => n + 1)
            }}>重新加载</Button>
          </div>
        ) : !devices ? <p role="status">正在加载设备信息…</p> : !devices.length && <p>暂无设备记录。</p>}
        {devices?.map((d) => (
          <SettingRow key={d.id} icon={Monitor} title={d.name || '未知设备'}
            detail={new Date(d.expires).toLocaleDateString() + ' 到期'}>
            {d.current ? <span className="statusBadge">本机</span> : (
              <Button variant="danger" disabled={busy} loading={pending === d.id}
                onClick={() => void perform(async () => {
                  await request('devices/' + d.id, 'DELETE')
                  setDevices((list) => list?.filter((device) => device.id !== d.id))
                }, '已撤销该设备的登录会话', d.id)}>
                {pending === d.id ? '撤销中…' : '撤销'}
              </Button>
            )}
          </SettingRow>
        ))}
        {error && <p role="alert">{error}</p>}
      </section>
      <section>
        <SettingRow icon={LogOut} title="结束所有会话" detail="包括当前设备，之后需要重新登录。">
          <Button variant="danger" disabled={busy} onClick={() => setConfirmExit(true)}>退出所有设备</Button>
        </SettingRow>
      </section>
      {confirmExit && <ConfirmDialog open onOpenChange={setConfirmExit} title="退出所有设备？"
        description="这台设备也将退出，请确认你记得主密码。" variant="destructive"
        confirmText="确认退出" onConfirm={() => logout(true)} />}
    </>
  )
}

export function DataSettings() {
  const { getSnapshot, sync, syncing, lastSyncedAt } = useVault()
  const transfer = useOverlay<boolean>()
  const { notify, busy, pending, perform } = useSettingsAction()
  function download() {
    const snapshot = getSnapshot()
    if (!snapshot) return notify('请先解锁保险库再导出', true)
    try {
      downloadBackup(snapshot)
      notify('已发起加密备份下载')
    } catch {
      notify('无法导出备份，请检查浏览器下载权限', true)
    }
  }
  return (
    <>
      <section>
        <SettingRow icon={RefreshCw} title="保险库同步" detail={lastSyncedAt ? '上次同步 ' + new Date(lastSyncedAt).toLocaleString() : '本次会话尚未同步'}>
          <Button variant="primary" disabled={busy} loading={syncing || pending === 'sync'} onClick={() => void perform(sync, '同步完成', 'sync')}>
            {syncing ? '正在同步…' : '立即同步'}
          </Button>
        </SettingRow>
      </section>
      <section>
        <h2>加密备份</h2>
        <SettingRow icon={Download} title="导出本机快照" detail="包含账户、文件夹和回收站。建议先同步，并单独保管导出时的主密码或恢复码。">
          <Button variant="secondary" disabled={syncing} onClick={download}>导出备份</Button>
        </SettingRow>
        <SettingRow icon={Upload} title="从备份追加" detail="先在本机解密预览，跳过重复账户，保留原有数据。">
          <Button variant="secondary" onClick={() => transfer.show(true)}>导入备份</Button>
        </SettingRow>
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
