import { afterEach, expect, it, vi } from 'vitest'
import { prepareSignIn } from '@/sync/access'
import { accessProof, prepareChange, prepareUpgrade, recoveryValue } from '../access'
import { makeHeader, openHeader, encodeChanges, readBackup, type Header } from '../records'
import { createAccountFromParsed } from '@/totp'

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

it('原样升级保留信封、密文和恢复码，拒绝错误凭据或不可读的条目', async () => {
  const { header, key, code } = await makeHeader(master)
  const snapshot = { header, revision: 7, items: await encodeChanges(key, [account], ['示例']) }
  const before = JSON.stringify(snapshot)
  const result = await prepareUpgrade(
    identity,
    snapshot,
    master,
    code.toLowerCase().replaceAll('-', ''),
    false,
  )
  expect(result.payload).not.toHaveProperty('header')
  expect(result.code).toBeUndefined()
  expect(result.payload.loginProof).toBe(
    await accessProof({ ...identity, email: ' TEST@example.com ' }, master, 'login'),
  )
  expect(result.payload.recoveryProof).toBe(await accessProof(identity, code, 'recovery'))
  expect(result.payload.recoveryProof).not.toBe(await accessProof(identity, code, 'login'))
  expect(result.payload.loginProof).not.toBe(
    await accessProof({ ...identity, scope: 'other' }, master, 'login'),
  )
  await expect(prepareUpgrade(identity, snapshot, 'incorrect', code, false)).rejects.toThrow()
  await expect(
    prepareUpgrade(identity, snapshot, master, 'ABCD-2345-6789-EFGH', false),
  ).rejects.toThrow()
  await expect(
    prepareUpgrade(
      identity,
      { ...snapshot, items: { wrong: snapshot.items[account.id] } },
      master,
      code,
      false,
    ),
  ).rejects.toThrow()
  expect(JSON.stringify(snapshot)).toBe(before)
  const rotated = await prepareUpgrade(identity, snapshot, master, '', false)
  if (!('header' in rotated.payload) || !rotated.code) throw Error('应换发恢复码')
  expect(rotated.payload.header.master).toEqual(header.master)
  expect(await openHeader(rotated.payload.header, rotated.code, true)).toEqual(key)
  const reset = await prepareUpgrade(identity, snapshot, replacement, code, true)
  if (!('header' in reset.payload)) throw Error('应生成新封装')
  expect(await openHeader(reset.payload.header, replacement)).toEqual(key)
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

it('升级只在预检和提交时验证原独立密码，解锁失败不提交', async () => {
  const { key, header, code } = await makeHeader(master)
  const form = new FormData()
  form.set('accountPassword', 'synthetic-account-password')
  form.set('recovery', code)
  const snapshot = { revision: 4, header, items: await encodeChanges(key, [account]) }
  const paths: string[] = []
  const bodies: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit) => {
      paths.push(path)
      bodies.push(String(init.body))
      return Response.json(path.endsWith('/preview') ? snapshot : { id: 'example' })
    }),
  )
  await expect(prepareSignIn('upgrade', identity, 'wrong-master', form)).rejects.toThrow()
  expect(paths).toEqual(['/api/access/preview'])
  const upgrade = await prepareSignIn('upgrade', identity, master, form)
  await upgrade.submit()
  expect(paths.at(-1)).toBe('/api/access/upgrade')
  for (const body of bodies) {
    for (const value of [master, code, account.secret, header.master.ct])
      expect(body).not.toContain(value)
  }
  expect(JSON.parse(bodies[2])).toMatchObject({ revision: 4, email: identity.email })
}, 30000)
