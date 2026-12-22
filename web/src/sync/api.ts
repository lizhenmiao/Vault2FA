import type { Snapshot } from '@/crypto/records'

// 请求头与后端校验约定一致，独立于界面名称。
const CLIENT_HEADER = 'X-Vault2FA'

export interface User {
  id: string
  email: string
  admin: boolean
  session: string
}
export interface Policy {
  mode: 'open' | 'closed' | 'invite'
  setup: boolean
  scope: string
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** 会话凭据只通过同源 HttpOnly Cookie 传递。用户标识用于阻止跨标签页串号。 */
export async function api<T>(path: string, method = 'GET', body?: unknown, user?: User): Promise<T> {
  const res = await fetch('/api/' + path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      [CLIENT_HEADER]: 'web',
      ...(user ? { 'X-Account': user.id } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) {
    const msg = await res.json().catch(() => null)
    throw new ApiError(res.status, msg?.error || '服务暂时不可用')
  }
  return res.json()
}

/** 其他设备永久删除后，服务端要求用完整快照替换已有缓存。 */
export async function fetchSnapshot(user: User, previous?: Snapshot): Promise<Snapshot> {
  const cursor = previous?.revision ?? 0
  const { full, ...delta } = await api<Snapshot & { full?: boolean }>(
    `vault?after=${cursor}&acceptFull=1`,
    'GET',
    undefined,
    user,
  )
  return { ...delta, items: full ? delta.items : { ...previous?.items, ...delta.items } }
}
