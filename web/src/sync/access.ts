/** 只在这里组装认证请求。主密码、恢复码和数据密钥均不加入请求体。 */
import { accessProof, prepareAccess, prepareUpgrade, type Identity } from '@/crypto/access'
import type { Snapshot } from '@/crypto/records'
import { api, type User } from './api'

export type AccessMode = 'login' | 'register' | 'upgrade' | 'recover' | 'upgradeReset'

export interface PreparedAccess {
  code?: string
  submit: () => Promise<User>
}

function submission(path: string, body: unknown, code?: string): PreparedAccess {
  return { code, submit: () => api<User>(path, 'POST', body) }
}

/** 旧账号仅在用户明确选择升级时走独立密码验证，禁止登录失败后自动降级。 */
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
  if (
    master !== field('confirm') &&
    (mode === 'register' || mode === 'recover' || mode === 'upgradeReset')
  )
    throw Error('两次主密码输入不一致')
  if (mode === 'register') {
    const { code, payload } = await prepareAccess(identity, master)
    return submission('register', { email, invite: field('invite').trim(), ...payload }, code)
  }
  const recovery = field('recovery')
  if (mode === 'recover') {
    const proof = await accessProof(identity, recovery, 'recovery')
    const { revision, header } = await api<Pick<Snapshot, 'revision' | 'header'>>(
      'access/preview',
      'POST',
      { email, proof, action: 'recover' },
    )
    const { code, payload } = await prepareAccess(identity, master, { header, code: recovery })
    return submission('access/recover', { email, proof, revision, ...payload }, code)
  }
  if (mode === 'upgrade' && !recovery && !form.has('rotate')) throw Error('请填写恢复码或选择换发')
  const proof = field('accountPassword')
  if (!proof || master === proof || proof === recovery)
    throw Error('请分别填写升级前的独立登录密码和保险库凭据')
  const snapshot = await api<Snapshot>('access/preview', 'POST', {
    email,
    proof,
    action: 'upgrade',
  })
  const { code, payload } = await prepareUpgrade(
    identity,
    snapshot,
    master,
    recovery,
    mode === 'upgradeReset',
  )
  return submission(
    'access/upgrade',
    { email, proof, revision: snapshot.revision, ...payload },
    code,
  )
}
