import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useEffectEvent,
} from 'react'
import type { Account } from '@/totp'
import { api, ApiError, fetchSnapshot, type User } from '@/sync/api'
import {
  openHeader,
  decodeItems,
  encodeChanges,
  uniqueAccounts,
  type Contents,
  type Snapshot,
} from '@/crypto/records'
import { getItem, setItem, removeItem } from '@/storage/db'
import type { AccessChange } from '@/crypto/access'
import { useAutoLock } from './useAutoLock'

const active = 'v3-active'
const cacheID = (u: User) => 'v3:' + u.id
const empty: Contents = { accounts: [], folders: [] }

export function message(e: unknown) {
  if (e instanceof TypeError || (e instanceof DOMException && e.name === 'TimeoutError'))
    return '连接失败，请检查网络并同步后重试'
  return e instanceof Error ? e.message : '操作失败'
}

/** 只持久化用户标识和密文，解密密钥不跨刷新和锁定。 */
export function useStateMachine() {
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<User | null>(null)
  const [unlocked, setUnlocked] = useState(false)
  const [data, setData] = useState(empty)
  const [minutes, setMinutes] = useState(5)
  const [status, setStatus] = useState('')
  const [lastSyncedAt, setLastSyncedAt] = useState<number>()
  const [syncing, setSyncing] = useState(false)
  const key = useRef<Uint8Array | null>(null)
  const snapshot = useRef<Snapshot | null>(null)
  const generation = useRef(0)
  const pending = useRef(false)
  const lock = useCallback(() => {
    generation.current++
    key.current?.fill(0)
    key.current = null
    setData(empty)
    setUnlocked(false)
  }, [])
  useAutoLock(lock, minutes, unlocked)

  const clear = useCallback(
    (u: User) => {
      lock()
      snapshot.current = null
      setLastSyncedAt(undefined)
      setUser(null)
      if (localStorage.getItem(active) === u.id) localStorage.removeItem(active)
      void removeItem(cacheID(u)).catch(() => setStatus('无法清除本机缓存'))
    },
    [lock],
  )

  const connect = useCallback(
    (u: User) => {
      lock()
      snapshot.current = null
      setLastSyncedAt(undefined)
      localStorage.setItem(active, u.id)
      setMinutes(Number(localStorage.getItem('lock:' + u.id)) || 5)
      setUser(u)
      setStatus('')
    },
    [lock],
  )

  useEffect(() => {
    let alive = true
    const id = localStorage.getItem(active)
    sessionStorage.removeItem('2fa-session-key')
    api<User>('me')
      .then((u) => {
        if (alive) connect(u)
      })
      .catch(async (e) => {
        if (!alive || !id) return
        if (e instanceof ApiError && e.status === 401) {
          localStorage.removeItem(active)
          await removeItem('v3:' + id)
          return
        }
        const cached = await getItem<{ user: User }>('v3:' + id)
        if (alive && cached) {
          connect(cached.user)
          setStatus('离线模式，仅可查看')
        }
      })
      .catch(() => {
        if (alive) setStatus('本机缓存不可用')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [connect])

  async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    if (!user) throw Error('请先登录')
    try {
      return await api<T>(path, method, body, user)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) clear(user)
      throw e
    }
  }
  async function logout(all = false) {
    if (!user) return
    lock()
    try {
      await request(all ? 'devices/all' : 'logout', all ? 'DELETE' : 'POST')
      clear(user)
    } catch {
      setStatus('退出失败，已锁定。请联网后重试')
    }
  }

  async function remember(u: User, value: Snapshot) {
    snapshot.current = value
    setLastSyncedAt(Date.now())
    setStatus('')
    try {
      await setItem(cacheID(u), { user: u, value })
    } catch {
      setStatus('本机缓存失败，离线不可用')
    }
  }

  async function pull(u: User, offline: boolean) {
    const cached = await getItem<{ value: Snapshot }>(cacheID(u)).catch(() => null)
    const previous = snapshot.current ?? cached?.value
    try {
      return { value: await fetchSnapshot(u, previous), online: true }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) clear(u)
      if (offline && previous && !(e instanceof ApiError)) return { value: previous, online: false }
      throw e
    }
  }

  async function unlock(password: string, signedIn?: User) {
    const owner = signedIn ?? user
    if (!owner) return
    const current = generation.current
    const { value, online } = signedIn
      ? { value: await fetchSnapshot(owner), online: true }
      : await pull(owner, true)
    const secret = await openHeader(value.header, password)
    let contents: Contents
    try {
      contents = await decodeItems(secret, value.items)
    } catch (error) {
      secret.fill(0)
      throw error
    }
    if (current !== generation.current) {
      secret.fill(0)
      return
    }
    if (signedIn) connect(owner)
    key.current = secret
    setData(contents)
    setUnlocked(true)
    if (online) await remember(owner, value)
    else {
      snapshot.current = value
      setStatus('离线模式，仅可查看')
    }
  }

  async function sync() {
    if (pending.current) throw Error('同步中，请稍后重试')
    if (!user || !key.current) throw Error('请解锁保险库')
    const secret = key.current
    const current = generation.current
    pending.current = true
    setSyncing(true)
    try {
      const { value } = await pull(user, false)
      if (current !== generation.current) return
      if (snapshot.current?.header.master.ct !== value.header.master.ct) {
        lock()
        setStatus('主密码已更新，请重新解锁')
        return
      }
      if (snapshot.current?.revision !== value.revision) {
        const next = await decodeItems(secret, value.items)
        if (current !== generation.current) return
        setData(next)
        await remember(user, value)
      } else {
        setLastSyncedAt(Date.now())
        setStatus('')
      }
    } catch (e) {
      setStatus(message(e))
      throw e
    } finally {
      pending.current = false
      setSyncing(false)
    }
  }

  const refreshNow = useEffectEvent(() => {
    if (document.hidden) return
    if (unlocked) void sync().catch(() => {})
    else void request('devices').catch(() => {})
  })
  useEffect(() => {
    if (!user) return
    const refresh = () => refreshNow()
    const changed = (e: StorageEvent) => {
      if (e.key === active && e.newValue !== user.id) {
        lock()
        location.reload()
      }
    }
    const timer = window.setInterval(refresh, 60000)
    window.addEventListener('storage', changed)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('storage', changed)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [lock, user])

  /** 服务端确认版本后，再更新当前会话和本机密文快照。 */
  async function writeChanges(changes: Account[], folders?: string[], purge: string[] = []) {
    const prev = snapshot.current,
      secret = key.current

    if (!user || !secret || !prev) throw Error('请解锁保险库')
    if (pending.current) throw Error('同步中，请稍后重试')
    const current = generation.current
    pending.current = true
    try {
      const items = await encodeChanges(secret, changes, folders)
      if (current !== generation.current) throw Error('保险库已锁定')
      const revision = await request<number>('vault', 'PUT', {
        revision: prev.revision,
        items,
        ...(purge.length ? { purge } : {}),
      })
      if (current !== generation.current) return
      const rows = new Map(data.accounts.map((row) => [row.id, row]))
      changes.forEach((row) => rows.set(row.id, row))
      const nextItems = { ...prev.items, ...items }
      for (const id of purge) {
        rows.delete(id)
        delete nextItems[id]
      }
      setData({ accounts: [...rows.values()], folders: folders ?? data.folders })
      await remember(user, { ...prev, revision, items: nextItems })
    } catch (e) {
      setStatus(message(e))
      throw e
    } finally {
      pending.current = false
    }
  }

  function save(changes: Account[], folders?: string[]) {
    return writeChanges(changes, folders)
  }

  /** 仅删除本次确认且仍在回收站的账户，服务端版本检查防止并发恢复被覆盖。 */
  async function purgeAccounts(ids: string[]) {
    const trash = new Set(data.accounts.filter((row) => row.deletedAt).map((row) => row.id))
    if (!ids.length || ids.some((id) => !trash.has(id))) {
      throw Error('回收站内容已变化，请关闭弹窗后重新确认')
    }
    await writeChanges([], undefined, ids)
  }

  async function addAccountsBatch(incoming: Account[], extra: string[] = []) {
    const rows = uniqueAccounts(data.accounts, incoming).map((a) => ({
      ...a,
      id: crypto.randomUUID(),
    }))
    const folders = [
      ...new Set([...data.folders, ...extra, ...rows.flatMap((a) => (a.folder ? [a.folder] : []))]),
    ]
    const changed = folders.length !== data.folders.length
    if (!rows.length && !changed) throw Error('没有可导入的新账户')
    await save(rows, changed ? folders : undefined)
    return rows.length
  }
  async function update(ids: string[], fields: Partial<Account>) {
    await save(
      data.accounts
        .filter((row) => ids.includes(row.id))
        .map((a) => ({ ...a, ...fields, id: a.id, updatedAt: new Date().toISOString() })),
    )
  }
  /** 凭据与信封同时保存，禁止后台同步和过期确认覆盖当前快照。 */
  async function changeAccess(payload: AccessChange) {
    const prev = snapshot.current
    const current = generation.current
    if (!user || !key.current || !prev || user.email !== payload.email)
      throw Error('请重新解锁保险库')
    if (pending.current) throw Error('同步中，请稍后重试')
    if (prev.revision !== payload.revision) throw Error('保险库已更新，请重新操作')
    pending.current = true
    try {
      const revision = await request<number>('access/change', 'POST', payload)
      if (current !== generation.current) return
      await remember(user, { ...prev, revision, header: payload.header })
    } finally {
      pending.current = false
    }
  }
  return {
    loading,
    user,
    unlocked,
    status,
    lastSyncedAt,
    syncing,
    minutes,
    unlock,
    lock,
    logout,
    sync,
    request,
    save,
    update,
    purgeAccounts,
    changeAccess,
    addAccountsBatch,
    ...data,
    getSnapshot: () => snapshot.current,
    setTimeoutMinutes: (n: number) => {
      localStorage.setItem('lock:' + user?.id, String(n))
      setMinutes(n)
    },
    updateAccount: (id: string, fields: Partial<Account>) => update([id], fields),
    deleteAccount: (id: string) => update([id], { deletedAt: new Date().toISOString() }),
  }
}

export const VaultContext = createContext<ReturnType<typeof useStateMachine> | null>(null)
export function useVault() {
  const model = useContext(VaultContext)
  if (!model) throw Error('缺少保险库上下文')
  return model
}
