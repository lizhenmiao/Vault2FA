/** 只在这里组装认证请求。主密码、恢复码和数据密钥均不加入请求体。 */
import { accessProof, prepareAccess, type Identity } from '@/crypto/access'
import type { Snapshot } from '@/crypto/records'
import { api, type User } from './api'

export type AccessMode = 'login' | 'register' | 'recover'

export interface PreparedAccess {
  code?: string
  submit: () => Promise<User>
}

function submission(path: string, body: unknown, code?: string): PreparedAccess {
  return { code, submit: () => api<User>(path, 'POST', body) }
}

/** 登录只提交派生值，注册与恢复等待用户保存恢复码后再提交。 */
export async function prepareSignIn(
  mode: AccessMode,
  identity: Identity,
  master: string,
  form: FormData,
): Promise<PreparedAccess> {
  const field = (name: string) => String(form.get(name) ?? '')
  const email = identity.email
  if (mode === 'login')
    return submission('login', { email, proof: await accessProof(identity, master, 'login') })
  if (master !== field('confirm')) throw Error('两次主密码输入不一致')
  if (mode === 'register') {
    const { code, payload } = await prepareAccess(identity, master)
    return submission('register', { email, invite: field('invite').trim(), ...payload }, code)
  }
  const recovery = field('recovery')
  const proof = await accessProof(identity, recovery, 'recovery')
  const { revision, header } = await api<Pick<Snapshot, 'revision' | 'header'>>(
    'access/preview',
    'POST',
    { email, proof },
  )
  const { code, payload } = await prepareAccess(identity, master, { header, code: recovery })
  return submission('access/recover', { email, proof, revision, ...payload }, code)
}
