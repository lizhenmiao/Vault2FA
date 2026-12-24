import { afterEach, expect, it, vi } from 'vitest'
import { prepareSignIn } from '@/sync/access'
import { accessProof, prepareChange, recoveryValue, verifyMaster } from '../access'
import { deriveLoginHash, deriveMasterKey } from '../derive'
import { makeHeader, openHeader, encodeChanges, readBackup, type Header } from '../records'
import { createAccountFromParsed } from '@/totp'

vi.mock('@/config/app', () => ({ APP_NAME: '示例应用' }))

const identity = { email: 'test@example.com', scope: 'synthetic-deployment' }
const master = 'synthetic-master-secret'
const replacement = 'synthetic-replacement-master'
const account = createAccountFromParsed({
  issuer: '测试',
  label: '示例',
  secret: 'JBSWY3DPEHPK3PXP',
  algorithm: 'SHA1',
  digits: 6,
  period: 30,
  type: 'totp',
})

afterEach(() => vi.unstubAllGlobals())

it('本机验证主密码不访问网络，不返回密钥，不接受恢复码或错误密码', async () => {
  const { header, code } = await makeHeader(master)
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  await expect(verifyMaster(header, master)).resolves.toBeUndefined()
  for (const input of [code, 'wrong']) {
    await expect(verifyMaster(header, input)).rejects.toThrow('当前主密码无法解锁保险库')
  }
  expect(request).not.toHaveBeenCalled()
}, 15000)

it('展示名变化后仍使用固定的账号认证协议', async () => {
  const salt = '["Vault2FA","synthetic-deployment","test@example.com","login"]'
  const key = await deriveMasterKey(master, salt)
  try {
    const proof = await accessProof(identity, master, 'login')
    expect(proof === await deriveLoginHash(key)).toBe(true)
  } finally {
    key.fill(0)
  }
})

it('认证值绑定部署、规范化邮箱和用途，恢复码允许省略分隔符', async () => {
  const { code } = await makeHeader(master)
  const login = await accessProof(identity, master, 'login')
  expect(login).toBe(await accessProof({ ...identity, email: ' TEST@example.com ' }, master, 'login'))
  expect(login).not.toBe(await accessProof({ ...identity, scope: 'other' }, master, 'login'))
  const recovery = await accessProof(identity, code, 'recovery')
  expect(recovery).not.toBe(await accessProof(identity, code, 'login'))
  expect(recovery).toBe(await accessProof(identity, code.toLowerCase().replaceAll('-', ''), 'recovery'))
}, 30000)

it('注册、登录和自助恢复请求不包含主密码、恢复码或明文数据', async () => {
  const requests: {
    path: string
    body: { header: Header; proof: string; loginProof: string; recoveryProof: string }
  }[] = []
  const form = new FormData()
  form.set('confirm', master)
  const registration = await prepareSignIn('register', identity, master, form)
  if (!registration.code) throw Error('缺少恢复码')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit) => {
      expect(new Headers(init.headers).get('X-Vault2FA')).toBe('web')
      const body = JSON.parse(String(init.body))
      requests.push({ path, body })
      return Response.json(
        path.endsWith('/preview')
          ? { revision: 5, header: requests[0].body.header }
          : { id: 'test' },
      )
    }),
  )
  await registration.submit()
  await (await prepareSignIn('login', identity, master, form)).submit()
  form.set('recovery', registration.code)
  form.set('confirm', replacement)
  const recovery = await prepareSignIn('recover', identity, replacement, form)
  expect(requests).toHaveLength(3)
  await recovery.submit()
  expect(requests.map((r) => r.path)).toEqual([
    '/api/register',
    '/api/login',
    '/api/access/preview',
    '/api/access/recover',
  ])
  expect(requests[1].body.proof).toBe(requests[0].body.loginProof)
  expect(requests[2].body.proof).toBe(requests[0].body.recoveryProof)
  expect(requests[3].body.recoveryProof).not.toBe(requests[0].body.recoveryProof)
  for (const value of [master, replacement, registration.code, recovery.code!])
    expect(JSON.stringify(requests)).not.toContain(value)
  const first = requests[0].body.header
  const updated = requests[3].body.header
  expect(await openHeader(updated, replacement)).toEqual(await openHeader(first, master))
  await expect(openHeader(updated, registration.code, true)).rejects.toThrow()
}, 30000)

it('修改主密码与更换恢复码分别只重封装一份密钥', async () => {
  const { header, key, code } = await makeHeader(master)
  const snapshot = { header, revision: 3, items: await encodeChanges(key, [account]) }
  const { payload } = await prepareChange(identity, snapshot, master, replacement)
  expect(payload.header.recovery).toEqual(header.recovery)
  expect(payload).not.toHaveProperty('recoveryProof')
  const next = { ...snapshot, header: payload.header }
  expect((await readBackup(next, code, true)).accounts).toEqual([account])
  expect((await readBackup(next, replacement, false)).accounts).toEqual([account])
  await expect(openHeader(next.header, master)).rejects.toThrow()
  const rotated = await prepareChange(identity, next, replacement)
  expect(rotated.payload.header.master).toEqual(payload.header.master)
  expect(rotated.payload).not.toHaveProperty('loginProof')
  expect(await openHeader(rotated.payload.header, rotated.code!, true)).toEqual(key)
  await expect(openHeader(rotated.payload.header, code, true)).rejects.toThrow()
  expect(() => recoveryValue('bad')).toThrow()
}, 30000)

it('恢复码无法解开信封时只请求预检，不提交新凭据', async () => {
  const { header } = await makeHeader(master)
  const { code } = await makeHeader(replacement)
  const form = new FormData()
  form.set('confirm', replacement)
  form.set('recovery', code)
  const request = vi.fn(async () => Response.json({ revision: 4, header }))
  vi.stubGlobal('fetch', request)
  await expect(prepareSignIn('recover', identity, replacement, form)).rejects.toThrow()
  expect(request).toHaveBeenCalledTimes(1)
}, 30000)
