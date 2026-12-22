/** 认证派生与格式 3 的信封解密使用不同的盐和用途，密钥只在当前操作中使用。 */
import { deriveLoginHash, deriveMasterKey } from './derive'
import { generateRecoveryCode, isValidRecoveryCode, normalizeRecoveryCode } from './recovery'
import {
  checkMaster,
  decodeItems,
  makeHeader,
  openHeader,
  wrap,
  type Header,
  type Snapshot,
} from './records'

export interface Identity {
  email: string
  scope: string
}

/** 认证盐绑定部署、邮箱与用途。部署标识随数据库备份保留，避免依赖访问域名。 */
export async function accessProof(
  identity: Identity,
  secret: string,
  purpose: 'login' | 'recovery',
) {
  const email = identity.email.trim().toLowerCase()
  if (!identity.scope || !email) throw Error('无法读取认证设置，请刷新页面后重试')
  const value = purpose === 'recovery' ? recoveryValue(secret) : secret
  const salt = JSON.stringify(['Vault2FA', identity.scope, email, purpose])
  const key = await deriveMasterKey(value, salt)
  try {
    return await deriveLoginHash(key)
  } finally {
    key.fill(0)
  }
}

/** 同时接受带分隔符和直接粘贴的 16 位恢复码。 */
export function recoveryValue(input: string) {
  const compact = input.toUpperCase().replace(/[\s-]/g, '')
  if (compact.length !== 16) throw Error('请检查恢复码，共 4 组，每组 4 位')
  const code = normalizeRecoveryCode(compact.replace(/(.{4})(?=.)/g, '$1-'))
  if (!isValidRecoveryCode(code)) throw Error('恢复码格式不正确')
  return code
}

async function credentials(identity: Identity, master: string, code: string) {
  return {
    loginProof: await accessProof(identity, master, 'login'),
    recoveryProof: await accessProof(identity, code, 'recovery'),
  }
}

/** 注册和恢复都先展示恢复码，调用方只提交 payload。 */
export async function prepareAccess(
  identity: Identity,
  master: string,
  source?: { header: Header; code: string },
) {
  checkMaster(master)
  const secret = source
    ? await openHeader(source.header, recoveryValue(source.code), true)
    : undefined
  const { key, header, code } = await makeHeader(master, secret)
  key.fill(0)
  return { code, payload: { header, ...(await credentials(identity, master, code)) } }
}

/** 已有账号必须在本机读通所有条目。正常迁移保留原信封与版本。 */
export async function prepareUpgrade(
  identity: Identity,
  snapshot: Snapshot,
  master: string,
  recovery: string,
  reset: boolean,
) {
  const { header, items } = snapshot
  const key = await openHeader(header, reset ? recoveryValue(recovery) : master, reset)
  try {
    await decodeItems(key, items)
    if (reset) {
      const { code, header: replacement } = await makeHeader(master, key)
      return {
        code,
        payload: { header: replacement, ...(await credentials(identity, master, code)) },
      }
    }
    if (!recovery) {
      const code = generateRecoveryCode()
      const replacement = { ...header, recovery: await wrap(code, key) }
      return {
        code,
        payload: { header: replacement, ...(await credentials(identity, master, code)) },
      }
    }
    const code = recoveryValue(recovery)
    const recovered = await openHeader(header, code, true)
    try {
      if (!key.every((byte, index) => byte === recovered[index]))
        throw Error('恢复码与当前保险库不匹配')
    } finally {
      recovered.fill(0)
    }
    return { code: undefined, payload: await credentials(identity, master, code) }
  } finally {
    key.fill(0)
  }
}

/** 修改主密码保留原恢复码，换发恢复码保留原主密码。 */
export async function prepareChange(
  identity: Identity,
  snapshot: Snapshot,
  current: string,
  next?: string,
) {
  if (next !== undefined) {
    checkMaster(next)
    if (next === current) throw Error('新主密码须与当前主密码不同')
  }
  const { header, revision } = snapshot
  const key = await openHeader(header, current).catch(() => {
    throw Error('当前主密码无法解锁保险库，请核对后重试')
  })
  try {
    const proof = await accessProof(identity, current, 'login')
    const base = { email: identity.email, proof, revision }
    if (next !== undefined) {
      return {
        code: undefined,
        payload: {
          ...base,
          header: { ...header, master: await wrap(next, key) },
          loginProof: await accessProof(identity, next, 'login'),
        },
      }
    }
    const code = generateRecoveryCode()
    return {
      code,
      payload: {
        ...base,
        header: { ...header, recovery: await wrap(code, key) },
        recoveryProof: await accessProof(identity, code, 'recovery'),
      },
    }
  } finally {
    key.fill(0)
  }
}
export type AccessChange = Awaited<ReturnType<typeof prepareChange>>['payload']
