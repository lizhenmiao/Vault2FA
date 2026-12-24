import { readLayout, saveLayout } from '@/utils/layout'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { FolderSelect } from '@/components/ui/Select'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownUp,
  Check,
  Clock3,
  Folder,
  FolderPlus,
  Grid2X2,
  Import,
  LayoutList,
  ListChecks,
  Menu,
  MoreHorizontal,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { message, useVault } from '@/hooks/useVault'
import { useToast } from '@/hooks/useToast'
import { usePendingAction } from '@/hooks/usePendingAction'
import { useOverlay } from '@/hooks/useOverlay'
import { searchAccounts, sortAccounts, generateTOTP, type Account } from '@/totp'
import { Brand } from '@/components/Brand'
import { LockVaultButton } from '@/components/LockVaultButton'
import { AccountRow } from '@/components/AccountRow'
import { AccountEditor } from '@/components/AddAccountDialog'
import { downloadBackup } from '@/storage/backup'
import { Transfer } from '@/components/Transfer'
import { ExportQRDialog } from '@/components/ExportQRDialog'
import { BaseModal } from '@/components/ui/BaseModal'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { DeleteAccountDialog } from '@/components/DeleteAccountDialog'
import { FolderAccountsDialog } from '@/components/FolderAccountsDialog'

const views = ['全部账户', '收藏', '最近使用', '回收站']
type Dialog =
  | 'add'
  | 'edit'
  | 'note'
  | 'secret'
  | 'qr'
  | 'delete'
  | 'import'
  | 'folder'
  | 'manage'
  | 'batchDelete'
  | 'move'
  | 'tag'
  | 'sort'
const colors = ['#225bff', '#8a4df2', '#ef8700', '#16a792']
const FORM_DETAILS: Partial<Record<Dialog, { title: string; loading: string; description?: string }>> = {
  folder: { title: '新建文件夹', loading: '创建中…' },
  manage: { title: '管理文件夹', loading: '保存中…', description: '移除文件夹时，其中的账户会回到未分类。' },
  move: { title: '移动到文件夹', loading: '移动中…' },
  tag: { title: '批量添加标签', loading: '添加中…' },
  batchDelete: { title: '将选中的账户移入回收站？', loading: '删除中…', description: '之后可以在回收站恢复。' },
}
const syncTime = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

function Tokens({ children }: { children: (now: number) => ReactNode }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000))
    const timer = setInterval(tick, 500)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return children(now)
}
export function VaultPage() {
  const v = useVault()
  const [view, setView] = useState(0)
  const [drawer, setDrawer] = useState(false)
  const [query, setQuery] = useState('')
  const { value: dialog, open: dialogOpen, key: dialogKey, show: setDialog, close } = useOverlay<Dialog>()
  const [id, setID] = useState('')
  const [copied, setCopied] = useState('')
  const { toast, notify } = useToast()
  const { busy, perform } = usePendingAction()
  const [actionError, setActionError] = useState<{ key?: string; text: string }>()
  const trashDeletion = useOverlay<{ ids: string[]; name?: string }>()
  const folderPicker = useOverlay<string>()
  const purgeTarget = trashDeletion.value
  const form = dialog && FORM_DETAILS[dialog]
  const [sort, setSort] = useState('name')
  const [cards, setCards] = useState(() => readLayout() === 'grid')
  const [picked, setPicked] = useState<string[] | null>(null)
  const [cursor, setCursor] = useState(-1)
  const [recent, setRecent] = useState<Record<string, string>>({})
  const input = useRef<HTMLInputElement>(null)
  const active = v.accounts.filter((a) => !a.deletedAt)
  const target = v.accounts.find((a) => a.id === id)
  const folder = v.folders[view - 4] ?? ''
  const title = views[view] ?? (folder || '全部账户')
  const last = (a: Account) => recent[a.id] ?? a.lastUsed ?? ''
  const scoped =
    view === 3
      ? v.accounts.filter((a) => a.deletedAt)
      : active.filter((a) =>
          view === 1 ? a.favorite : view === 2 ? last(a) : folder ? a.folder === folder : true,
        )
  const rows = sortAccounts(searchAccounts(scoped, query))
  if (view === 2 || sort === 'recent') rows.sort((a, b) => last(b).localeCompare(last(a)))
  else if (sort === 'updated') rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const layoutLabel = cards ? '切换到列表视图' : '切换到网格视图'
  function toggleLayout() {
    const next = !cards
    setCards(next)
    try {
      saveLayout(next ? 'grid' : 'list')
    } catch {
      // 本地存储不可用时，本次仍可切换视图。
    }
  }
  function clearSearch() {
    setQuery('')
    setCursor(-1)
    input.current?.focus()
  }
  function go(index: number) {
    setView(index)
    setDrawer(false)
    setPicked(null)
    setQuery('')
    setCursor(-1)
    close()
  }
  function run(action: string, fn: () => Promise<unknown>, success = '') {
    return perform(action, async () => {
      setActionError(undefined)
      try {
        await fn()
        if (dialogOpen) close()
        if (dialogOpen || picked) setPicked(null)
        notify(success)
      } catch (e) {
        const text = message(e)
        setActionError({ key: dialogKey, text })
        notify(text, true)
      }
    })
  }
  function openAccount(action: 'edit' | 'secret' | 'note' | 'qr' | 'delete', accountId: string) {
    setID(accountId)
    setDialog(action)
  }
  async function syncNow() {
    try {
      await v.sync()
      notify('同步完成')
    } catch (e) {
      notify(message(e), true)
    }
  }
  async function copy(a: Account, token: string) {
    if (!token) return
    try {
      await navigator.clipboard.writeText(token)
      setCopied(a.id)
      const now = new Date().toISOString()
      setRecent((timestamps) => ({ ...timestamps, [a.id]: now }))
      if (!v.status) void v.update([a.id], { lastUsed: now }).catch(() => {})
    } catch {
      notify('复制失败，请检查浏览器剪贴板权限', true)
    }
  }
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(''), 2300)
    return () => clearTimeout(t)
  }, [copied])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || dialog || purgeTarget || folderPicker.value || e.isComposing) return
      if (e.target instanceof Element && e.target.closest('[role="menu"]')) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
      if (e.key === 'Escape') {
        setQuery('')
        setCursor(-1)
        setPicked(null)
        setDrawer(false)
      }
      if (e.target !== input.current || !rows.length || view === 3 || picked) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const index = Math.max(
          0,
          Math.min(rows.length - 1, cursor + (e.key === 'ArrowDown' ? 1 : -1)),
        )
        setCursor(index)
        document.querySelectorAll('.account')[index]?.scrollIntoView({ block: 'nearest' })
      }
      if (e.key === 'Enter') {
        const row = rows[Math.max(0, cursor)]
        if (row) void copy(row, generateTOTP(row).token)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const nav = (i: number, icon: ReactNode, name: string, count?: number) => (
    <Button variant="plain" key={i} aria-current={view === i} onClick={() => go(i)}>
      {icon}
      <span>{name}</span>
      {count !== undefined && <small>{count}</small>}
    </Button>
  )
  const selected = picked ?? []
  const menu = (name: string, icon: ReactNode, fn: () => void) => (
    <Button variant="plain" onClick={fn} className="menuItem" disabled={Boolean(busy)}>
      {icon}
      {name}
    </Button>
  )
  const formError = actionError?.key === dialogKey ? actionError?.text : undefined

  function submitVaultForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dialog) return
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    void run(dialog, async () => {
      if (dialog === 'move') return v.update(selected, { folder: name })
      if (dialog === 'batchDelete') return v.update(selected, { deletedAt: new Date().toISOString() })
      if (!name) throw Error('名称不能为空')
      if (dialog === 'tag') {
        return v.save(active.filter((a) => selected.includes(a.id)).map((a) => ({
          ...a,
          tags: [...new Set([...(a.tags ?? []), name])],
          updatedAt: new Date().toISOString(),
        })))
      }
      if (v.folders.includes(name)) throw Error('文件夹已存在')
      if (dialog === 'folder') {
        await v.save([], [...v.folders, name])
        go(v.folders.length + 4)
        return
      }
      await v.save(
        v.accounts.filter((a) => a.folder === folder).map((a) => ({ ...a, folder: name })),
        v.folders.map((f) => (f === folder ? name : f)),
      )
    })
  }

  function removeFolder() {
    void run('remove-folder', async () => {
      await v.save(
        v.accounts.filter((a) => a.folder === folder).map((a) => ({ ...a, folder: '' })),
        v.folders.filter((f) => f !== folder),
      )
      go(0)
    })
  }
  return (
    <div className="workspace">
      <Button
        variant="plain"
        className={drawer ? 'shade shown' : 'shade'}
        aria-label="关闭导航"
        inert={!drawer}
        onClick={() => setDrawer(false)}
      />
      <aside className={drawer ? 'shown' : ''}>
        <Brand />
        <nav>
          {nav(0, <Grid2X2 />, views[0], active.length)}
          {nav(1, <Star />, views[1], active.filter((a) => a.favorite).length)}
          {nav(2, <Clock3 />, views[2])}
          <div className="sectionHead">
            文件夹
            <Button
              variant="icon"
              aria-label="新建文件夹"
              onClick={() => {
                setDrawer(false)
                setDialog('folder')
              }}
            >
              <Plus />
            </Button>
          </div>
          {v.folders.map((f, i) => nav(i + 4, <Folder color={colors[i % colors.length]} />, f))}
          <hr />
          {nav(3, <Trash2 />, views[3])}
          {menu('导入备份', <Import />, () => {
            setDrawer(false)
            setDialog('import')
          })}
        </nav>
        <div className="sideEnd">
          <div className="syncPanel">
            <Button
              variant="link"
              className="sync"
              disabled={v.syncing}
              onClick={() => void syncNow()}
            >
              <RefreshCw className={v.syncing ? 'motion-safe:animate-spin' : undefined} aria-hidden />
              {v.syncing ? '正在同步…' : v.status ? '重试同步' : '立即同步'}
            </Button>
            <p className="syncTime">
              {v.lastSyncedAt ? (
                <>
                  上次同步 <time dateTime={new Date(v.lastSyncedAt).toISOString()}>
                    {syncTime.format(v.lastSyncedAt)}
                  </time>
                </>
              ) : (
                '本次会话尚未同步'
              )}
            </p>
          </div>
          <Link className="profile" aria-label="打开设置" to="/settings" title={v.user?.email}>
            <b>{v.user?.email[0].toUpperCase()}</b>
            <span>{v.user?.email.split('@')[0]}</span>
            <Settings size={20} />
          </Link>
        </div>
      </aside>
      <main className="board">
        <header className="tools">
          <Button
            variant="plain"
            className="mobileBrand"
            aria-label="导航"
            onClick={() => setDrawer(true)}
          >
            <Menu size={19} />
            <Brand />
          </Button>
          <div className="searchBox">
            <Search />
            <Input
              ref={input}
              type="search"
              aria-label="搜索账户"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setCursor(-1)
              }}
              placeholder="搜索服务、邮箱或标签"
            />
            {query ? (
              <Button variant="icon" aria-label="清除搜索" onClick={clearSearch}><X /></Button>
            ) : (
              <kbd>{navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K'}</kbd>
            )}
          </div>
          <Button
            variant="primary"
            className="add"
            aria-label="添加账户"
            onClick={() => setDialog('add')}
          >
            <Plus />
            <span>添加账户</span>
          </Button>
          <LockVaultButton onLock={v.lock} />
          <div className="seg mobileTabs">
            {['全部', '收藏', '最近'].map((n, i) => (
              <Button variant="plain" key={n} aria-pressed={view === i} onClick={() => go(i)}>
                {n}
              </Button>
            ))}
            <Button
              variant="plain"
              className="mobileViewToggle"
              aria-label={layoutLabel}
              onClick={toggleLayout}
            >
              {cards ? <LayoutList /> : <Grid2X2 />}
            </Button>
            <Button variant="plain" aria-label="管理账户" onClick={() => setDialog('sort')}>
              <MoreHorizontal size={18} />
            </Button>
          </div>
        </header>
        {v.status && (
          <Button
            variant="plain"
            className="warning"
            disabled={v.syncing}
            onClick={() => void syncNow()}
          >
            {v.status} · {v.syncing ? '正在同步…' : '重试同步'}
          </Button>
        )}
        <section className={'boardTitle ' + (view >= 3 ? 'visibleTitle' : '')}>
          <h1>
            {title}
            <small>{rows.length}</small>
          </h1>
          {folder && (
            <>
              <Button variant="icon" aria-label="管理文件夹" onClick={() => setDialog('manage')}>
                <Pencil />
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="folderAdd"
                disabled={Boolean(busy) || v.syncing}
                onClick={() => folderPicker.show(folder)}
              >
                <FolderPlus aria-hidden />
                添加现有账户
              </Button>
            </>
          )}
          {view === 3 && scoped.length > 0 && (
            <Button
              type="button"
              variant="danger"
              className="ml-auto"
              disabled={Boolean(busy) || v.syncing}
              onClick={() => trashDeletion.show({ ids: scoped.map((row) => row.id) })}
            >
              <Trash2 aria-hidden />
              清空回收站
            </Button>
          )}
          <div className="line desktopTools">
            <Button
              variant="square"
              aria-label="排序"
              title="排序"
              onClick={() => setDialog('sort')}
            >
              <ArrowDownUp />
            </Button>
            <Button
              variant="square"
              aria-label={layoutLabel}
              title={layoutLabel}
              onClick={toggleLayout}
            >
              {cards ? <LayoutList /> : <Grid2X2 />}
            </Button>
            <Button
              variant="square"
              aria-label="批量管理"
              title="批量管理"
              onClick={() => setPicked(picked ? null : [])}
            >
              <ListChecks />
            </Button>
          </div>
        </section>
        {picked && (
          <div className="batch line">
            <Button variant="ghost" onClick={() => setPicked(rows.map((a) => a.id))}>
              全选
            </Button>
            <span>已选 {selected.length}</span>
            {selected.length > 0 && (
              <>
                {view === 3 ? (
                  <Button
                    variant="ghost"
                    loading={busy === 'restore-selected'}
                    disabled={Boolean(busy)}
                    onClick={() =>
                      void run('restore-selected', () => v.update(selected, { deletedAt: null }), '已恢复')
                    }
                  >
                    {busy === 'restore-selected' ? '恢复中…' : '恢复'}
                  </Button>
                ) : (
                  <>
                    <Button variant="ghost" onClick={() => setDialog('move')}>
                      移动
                    </Button>
                    <Button variant="ghost" onClick={() => setDialog('tag')}>
                      标签
                    </Button>
                    <Button variant="danger" onClick={() => setDialog('batchDelete')}>
                      删除
                    </Button>
                  </>
                )}
                <Button variant="ghost" onClick={() => downloadBackup(v.getSnapshot()!, selected)}>
                  加密导出
                </Button>
              </>
            )}
            <Button variant="icon" aria-label="取消选择" onClick={() => setPicked(null)}>
              <X size={17} />
            </Button>
          </div>
        )}
        <div className={cards ? 'accounts cards' : 'accounts'} data-layout={cards ? 'grid' : 'list'}>
          <Tokens>
            {(now) =>
              rows.map((a, i) => (
                <AccountRow
                  now={now}
                  key={a.id}
                  row={a}
                  copied={copied === a.id}
                  focused={cursor === i}
                  selecting={!!picked}
                  checked={selected.includes(a.id)}
                  toggle={() =>
                    setPicked(
                      selected.includes(a.id)
                        ? selected.filter((x) => x !== a.id)
                        : [...selected, a.id],
                    )
                  }
                  edit={() => openAccount('edit', a.id)}
                  viewNote={() => openAccount('note', a.id)}
                  viewSecret={() => openAccount('secret', a.id)}
                  exportQR={() => openAccount('qr', a.id)}
                  trash={() => openAccount('delete', a.id)}
                  favorite={() => void run(
                    `favorite:${a.id}`,
                    () => v.update([a.id], { favorite: !a.favorite }),
                    a.favorite ? '已取消收藏' : '已收藏',
                  )}
                  savingFavorite={busy === `favorite:${a.id}`}
                  copy={(code) => void copy(a, code)}
                  restore={() => void run(a.id, () => v.update([a.id], { deletedAt: null }), '已恢复')}
                  restoring={busy === a.id}
                  actionsDisabled={Boolean(busy) || v.syncing}
                  purge={() => trashDeletion.show({ ids: [a.id], name: a.issuer + ' · ' + a.label })}
                />
              ))
            }
          </Tokens>
        </div>
        {!rows.length && (
          <div className="empty">
            <div>
              <QrCode size={38} />
            </div>
            <h2>
              {query
                ? '没有匹配的账户'
                : view === 0
                  ? '添加你的第一个账户'
                  : view === 1
                    ? '还没有收藏'
                    : view === 2
                      ? '还没有使用记录'
                      : view === 3
                        ? '回收站为空'
                        : '文件夹为空'}
            </h2>
            {query ? (
              <Button variant="link" onClick={clearSearch}>清除筛选，返回当前列表</Button>
            ) : view === 0 ? (
              <>
                <p>扫描二维码、手动输入或导入加密备份。</p>
                <Button variant="primary" onClick={() => setDialog('add')}>
                  添加账户
                </Button>
                <Button variant="link" onClick={() => setDialog('import')}>
                  导入加密备份
                </Button>
              </>
            ) : (
              <Button variant="link" onClick={() => go(0)}>
                查看全部账户
              </Button>
            )}
          </div>
        )}
      </main>
      {(dialog === 'add' || ((dialog === 'edit' || dialog === 'secret') && target && !target.deletedAt)) && (
        <AccountEditor
          key={dialogKey}
          open={dialogOpen}
          account={dialog === 'add' ? undefined : target}
          showSecret={dialog === 'secret'}
          folder={folder}
          onClose={close}
        />
      )}
      {dialog === 'import' && (
        <Transfer
          key={dialogKey}
          open={dialogOpen}
          close={(count) => {
            close()
            if (count !== undefined) {
              go(0)
              notify('已导入 ' + count + ' 个账户')
            }
          }}
        />
      )}
      {dialog === 'note' && target?.note && !target.deletedAt && (
        <BaseModal
          key={dialogKey}
          open={dialogOpen}
          onClose={close}
          title="账户备注"
          compact
        >
          <p className="mb-3">{target.issuer} · {target.label}</p>
          <div className="whitespace-pre-wrap wrap-anywhere select-text">{target.note}</div>
        </BaseModal>
      )}
      {dialog === 'qr' && dialogOpen && target && !target.deletedAt && (
        <ExportQRDialog key={dialogKey} account={target} onClose={close} />
      )}
      {dialog === 'delete' && (
        <DeleteAccountDialog key={dialogKey} open={dialogOpen} account={target ?? null} onOpenChange={close} />
      )}
      {folderPicker.value && (
        <FolderAccountsDialog
          key={folderPicker.key}
          open={folderPicker.open}
          folder={folderPicker.value}
          onClose={folderPicker.close}
          onMoved={(count) => {
            folderPicker.close()
            notify(`已移入 ${count} 个账户`)
          }}
        />
      )}
      {purgeTarget && (
        <ConfirmDialog
          key={trashDeletion.key}
          open={trashDeletion.open}
          onOpenChange={trashDeletion.close}
          title={purgeTarget.name ? '永久删除账户？' : '清空回收站？'}
          description={
            purgeTarget.name
              ? `将永久删除「${purgeTarget.name}」。删除后无法从回收站恢复。`
              : `将永久删除回收站中的 ${purgeTarget.ids.length} 个账户。删除后无法从回收站恢复。`
          }
          confirmText={purgeTarget.name ? '永久删除' : '清空回收站'}
          pendingText={purgeTarget.name ? '删除中…' : '清空中…'}
          variant="destructive"
          onConfirm={async () => {
            await v.purgeAccounts(purgeTarget.ids)
            setPicked(null)
            notify(purgeTarget.name ? '账户已永久删除' : '回收站已清空')
          }}
        />
      )}
      {dialog === 'sort' && (
        <BaseModal key={dialogKey} open={dialogOpen} onClose={close} title="排序与管理" compact>
          {Object.entries({ name: '按名称', recent: '按最近使用', updated: '按更新时间' }).map(
            ([key, label]) => (
              <Button
                variant="plain"
                key={key}
                className="menuItem"
                onClick={() => {
                  setSort(key)
                  close()
                }}
              >
                {label}
                {sort === key && <Check />}
              </Button>
            ),
          )}
          {menu('批量管理', <ListChecks />, () => {
            setPicked([])
            close()
          })}
          {menu('导入备份', <Import />, () => setDialog('import'))}
        </BaseModal>
      )}
      {dialog && form && (
        <BaseModal
          key={dialogKey}
          open={dialogOpen}
          onClose={close}
          busy={Boolean(busy)}
          title={form.title}
          description={form.description}
          onSubmit={submitVaultForm}
          error={formError}
          footer={
            <>
              {dialog === 'manage' && (
                <Button
                  variant="danger"
                  type="button"
                  className="mr-auto"
                  disabled={Boolean(busy)}
                  loading={busy === 'remove-folder'}
                  onClick={removeFolder}
                >
                  {busy === 'remove-folder' ? '移除中…' : '移除文件夹'}
                </Button>
              )}
              <Button variant="secondary" type="button" onClick={close} disabled={Boolean(busy)}>
                取消
              </Button>
              <Button variant={dialog === 'batchDelete' ? 'destructive' : 'primary'} type="submit" disabled={Boolean(busy)} loading={busy === dialog}>
                {busy === dialog ? form.loading : '确认'}
              </Button>
            </>
          }
        >
          {dialog !== 'batchDelete' && (
            <div className="fields">
              {dialog === 'move' ? (
                <FolderSelect name="name" folders={v.folders} disabled={Boolean(busy)} />
              ) : (
                <Input
                  aria-label="名称"
                  name="name"
                  disabled={Boolean(busy)}
                  data-autofocus
                  required
                  maxLength={40}
                  defaultValue={dialog === 'manage' ? folder : ''}
                />
              )}
            </div>
          )}
        </BaseModal>
      )}
      {toast}
    </div>
  )
}
