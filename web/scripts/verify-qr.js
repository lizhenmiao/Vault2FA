/**
 * 使用生产前端、内存中的模拟 API 和合成二维码运行浏览器回归。
 * 浏览器不请求真实相机，不连接数据库或远程服务。
 */
import { strict as assert } from 'node:assert'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import QRCode from 'qrcode'
import protobuf from 'protobufjs/minimal.js'
import sharp from 'sharp'
import { verifySettings } from './verify-settings.js'

const app = await preview({ preview: { host: '127.0.0.1', port: 0, open: false, proxy: {} } })
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
})
try {
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: { width: 390, height: 844 },
  })
  page.setDefaultTimeout(15000)
  const user = { id: 'test-id', email: 'test@example.com', admin: true }
  const logoVersion = 'a'.repeat(64)
  const logoPath = '/api/brand-assets/google/' + logoVersion
  const logo = await sharp({
    create: { width: 96, height: 96, channels: 4, background: '#1954ff' },
  })
    .png()
    .toBuffer()
  const snapshot = { revision: 1, items: {} }
  let writes = 0,
    leaked = false
  let nextWrite
  function pauseNextWrite(status = 200) {
    const started = Promise.withResolvers()
    const finished = Promise.withResolvers()
    nextWrite = { status, started, finished }
    return { started: started.promise, release: finished.resolve }
  }
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const data = req.postDataJSON()
    if (/JBSWY3DPEHPK3PXP|test-master-|synthetic-import-password|test:ops|otpauth:/.test(req.postData() || '')) leaked = true
    if (path === '/api/me') return route.fulfill({ status: 401, json: {} })
    if (path === '/api/brand-icons') {
      return route.fulfill({
        json: [
          {
            id: 'google',
            name: 'Google',
            aliases: ['google'],
            domains: ['google.com'],
            version: logoVersion,
          },
        ],
      })
    }
    if (path === logoPath) return route.fulfill({ contentType: 'image/png', body: logo })
    if (path === '/api/policy') return route.fulfill({ json: { mode: 'open', setup: false, scope: 'test-scope' } })
    if (path === '/api/access/change') {
      snapshot.header = data.header
      return route.fulfill({ json: ++snapshot.revision })
    }
    if (path === '/api/register') {
      snapshot.header = data.header
      return route.fulfill({ json: user })
    }
    if (path === '/api/vault' && req.method() === 'PUT') {
      writes++
      if (nextWrite) {
        const { status, started, finished } = nextWrite
        nextWrite = undefined
        started.resolve()
        await finished.promise
        if (status !== 200) return route.fulfill({ status, json: { error: '请同步后重试' } })
      }
      Object.assign(snapshot.items, data.items)
      for (const id of data.purge ?? []) delete snapshot.items[id]
      return route.fulfill({ json: ++snapshot.revision })
    }
    if (path === '/api/vault') return route.fulfill({ json: snapshot })
    return route.abort()
  })
  const button = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const fill = (name, value) => page.locator('input[name=' + name + ']').fill(value)
  const show = (text) => page.getByText(text, { exact: false }).first().waitFor()
  const file = async (text, scale = 8) =>
    page
      .locator('input[type=file]')
      .first()
      .setInputFiles({
        name: 'test.png',
        mimeType: 'image/png',
        buffer: await QRCode.toBuffer(text, { scale }),
      })
  const confirm = async (count) => {
    await button('确认添加 ' + count + ' 个账户')
    await page.locator('form').waitFor({ state: 'hidden' })
  }
  await page.goto(app.resolvedUrls.local[0])
  await button('注册新账号')
  await fill('email', user.email)
  await fill('master', 'test-master-password')
  await fill('confirm', 'test-master-password')
  await button('创建账号')
  await page.locator('input[type=checkbox]').check()
  await button('确认并完成注册')
  const accountList = page.locator('.accounts')
  await accountList.waitFor()
  assert.equal(await accountList.evaluate((node) => getComputedStyle(node).display), 'grid')
  await button('切换到列表视图')
  assert.equal(await accountList.getAttribute('data-layout'), 'list')
  assert.equal(await page.evaluate(() => localStorage.getItem('vault-layout')), 'list')
  await button('切换到网格视图')
  await button('添加账户')
  const single =
    'otpauth://totp/Google:test?secret=JBSWY3DPEHPK3PXP&issuer=Google&algorithm=SHA256&digits=8&period=60'
  await file('https://example.com')
  await show('解析 otpauth URI 失败')
  await file(single, 34)
  await show('SHA256 · 8 位 · 60 秒')
  assert.equal(writes, 0)
  await confirm(1)
  const googleLogo = page.locator('.account img[src="' + logoPath + '"]')
  await googleLogo.waitFor()
  await page.waitForFunction(
    (path) => document.querySelector('.account img[src="' + path + '"]')?.naturalWidth === 96,
    logoPath,
  )
  await button('添加账户')
  await file(single)
  await show('账户已存在')
  const w = protobuf.Writer.create()
  for (const name of ['Work', 'Home']) {
    w.uint32(10)
      .fork()
      .uint32(10)
      .bytes(Buffer.from('example-secret-' + name))
      .uint32(18)
      .string(name + ':test:ops')
      .uint32(26)
      .string(name)
      .uint32(32)
      .int32(1)
      .uint32(40)
      .int32(1)
      .uint32(48)
      .int32(2)
      .ldelim()
  }
  const data = Buffer.from(w.uint32(24).uint32(2).finish()).toString('base64')
  await file('otpauth-migration://offline?foo=1&data=' + encodeURIComponent(data))
  await show('第 1 / 2 张')
  await show('test:ops')
  await confirm(2)
  await button('添加账户')
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('denied', 'NotAllowedError')
    }
  })
  await button('扫描二维码')
  await show('请允许摄像头权限')
  await button('关闭扫码')
  // 画布生成重复的视频帧，验证同一码不会触发多次写入。
  await page.evaluate(
    async (image) => {
      const canvas = document.createElement('canvas')
      canvas.width = 1280
      canvas.height = 720
      const painter = canvas.getContext('2d')
      const img = new Image()
      img.src = image
      await img.decode()
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(20)
        window.fakeTrack = stream.getVideoTracks()[0]
        function draw() {
          if (window.fakeTrack.readyState === 'ended') return
          painter.fillStyle = 'white'
          painter.fillRect(0, 0, 1280, 720)
          painter.drawImage(img, 540, 260, 200, 200)
          requestAnimationFrame(draw)
        }
        draw()
        return stream
      }
    },
    await QRCode.toDataURL('otpauth://totp/Camera:demo?secret=GEZDGNBVGY3TQOJQ&issuer=Camera'),
  )
  await button('扫描二维码')
  await page.locator('.preview').getByText('Camera').waitFor()
  await page.waitForFunction(() => window.fakeTrack.readyState === 'ended')
  await confirm(1)
  assert.equal(writes, 3)
  assert.equal(await page.locator('.account').count(), 4)
  assert.equal(leaked, false)
  console.log('已验证图片识别、异常和重复码、批量迁移、权限拒绝、模拟视频流、相机释放及密文提交')

  await button('导航')
  await button('新建文件夹')
  const modal = page.getByRole('dialog')
  await modal.getByRole('textbox', { name: '名称' }).fill('回归测试文件夹')
  const failedFolder = pauseNextWrite(409)
  await button('确认')
  await failedFolder.started
  const creatingFolder = modal.getByRole('button', { name: '创建中…' })
  await creatingFolder.waitFor()
  assert.equal(await creatingFolder.isDisabled(), true)
  await modal.locator('form').evaluate((form) => form.requestSubmit())
  await page.keyboard.press('Escape')
  assert.equal(await modal.isVisible(), true)
  failedFolder.release()
  await modal.getByText('请同步后重试', { exact: true }).waitFor()
  assert.equal(writes, 4)
  await button('确认')
  await modal.waitFor({ state: 'hidden' })
  assert.equal(writes, 5)

  const go = async (name) => {
    await button('导航')
    await page.locator('aside').getByRole('button', { name }).first().click()
  }
  const folderSearch = modal.getByRole('searchbox', { name: '搜索可移入账户' })
  await button('添加现有账户')
  await folderSearch.fill('Camera')
  await button('全选搜索结果')
  await button('移入 1 个账户')
  await modal.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.account').count(), 1)
  assert.equal(writes, 6)

  await button('导航')
  await button('新建文件夹')
  await modal.getByRole('textbox', { name: '名称' }).fill('另一个测试文件夹')
  await button('确认')
  await modal.waitFor({ state: 'hidden' })
  await button('添加现有账户')
  await folderSearch.fill('Google')
  await button('全选搜索结果')
  await folderSearch.fill('Camera')
  await button('全选搜索结果')
  await modal.getByText('其中 1 个账户将从其他文件夹移入。').waitFor()
  await button('移入 2 个账户')
  await modal.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.account').count(), 2)
  assert.equal(writes, 8)
  await button('添加现有账户')
  await folderSearch.fill('Camera')
  await modal.getByText('没有匹配的账户，可以换一个关键词。').waitFor()
  await button('取消')

  await go('全部账户')
  const google = page.locator('.account').filter({ hasText: 'Google' })
  const favorite = google.getByRole('button', { name: /^收藏 / })
  await favorite.click()
  await google.getByRole('button', { name: /^收藏 /, pressed: true }).waitFor()
  const more = google.getByRole('button', { name: /更多操作/, disabled: false })
  await more.focus()
  await page.keyboard.press('Enter')
  const accountMenu = page.getByRole('menu')
  await accountMenu.getByRole('menuitem', { name: '编辑账户' }).waitFor()
  assert.equal(await accountMenu.getByText('查看备注').count(), 0)
  assert.equal(await modal.count(), 0)
  await page.keyboard.press('Escape')
  await accountMenu.waitFor({ state: 'hidden' })
  await page.waitForFunction((label) => document.activeElement?.getAttribute('aria-label') === label, await more.getAttribute('aria-label'))
  await more.click()
  await accountMenu.getByRole('menuitem', { name: '编辑账户' }).click()

  await page.setViewportSize({ width: 390, height: 430 })
  const editor = page.getByRole('dialog', { name: '编辑账户' })
  await editor.waitFor()
  const secret = editor.locator('input[name=secret]')
  const verification = page.getByRole('dialog', { name: '验证主密码' })
  const verify = async (password = 'test-master-password') => {
    await verification.locator('input[name=master]').fill(password)
    await verification.getByRole('button', { name: '验证', exact: true }).click()
  }
  const beforeReveal = writes
  assert.equal(await secret.inputValue(), '')
  await button('显示密钥')
  await verify('test-master-incorrect')
  await verification.getByRole('alert').waitFor()
  assert.equal(await page.locator('input[name=secret]').inputValue(), '')
  await verification.getByText('取消').click()
  await button('显示密钥')
  await verify()
  await button('隐藏密钥')
  assert.equal(await secret.getAttribute('type'), 'password')
  await button('显示密钥')
  assert.equal(await secret.getAttribute('type'), 'text')
  assert.equal(await secret.inputValue(), 'JBSWY3DPEHPK3PXP')
  // 使用内存替身，避免浏览器回归改写系统剪贴板。
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (s) => { window.copiedTestSecret = s === 'JBSWY3DPEHPK3PXP' } },
    })
  })
  await button('复制密钥')
  await editor.getByRole('status').waitFor()
  assert.equal(await page.evaluate(() => window.copiedTestSecret), true)
  await page.evaluate(() => { delete navigator.clipboard })
  await button('取消')
  await modal.waitFor({ state: 'hidden' })
  assert.equal(writes, beforeReveal)
  await more.click()
  await accountMenu.getByRole('menuitem', { name: '编辑账户' }).click()
  await editor.waitFor()
  assert.equal(await secret.inputValue(), '')
  const dimensions = await editor.evaluate((panel) => {
    const header = panel.querySelector('.modalHeader')
    const body = panel.querySelector('.modalBody')
    const footer = panel.querySelector('.modalFooter')
    const top = header.getBoundingClientRect().top
    const bottom = footer.getBoundingClientRect().bottom
    body.scrollTop = body.scrollHeight
    const result = {
      scrolled: body.scrollTop > 0,
      panelScroll: panel.scrollTop,
      topFixed: top === header.getBoundingClientRect().top,
      bottomFixed: bottom === footer.getBoundingClientRect().bottom,
      footerVisible: bottom <= window.innerHeight,
    }
    body.scrollTop = 0
    return result
  })
  assert.deepEqual(dimensions, { scrolled: true, panelScroll: 0, topFixed: true, bottomFixed: true, footerVisible: true })
  const longLabel = 'long-account-identifier-for-the-vault-grid@example.com'
  const note = '合成测试备注'
  await editor.getByLabel('邮箱或账号').fill(longLabel)
  await editor.getByLabel('备注').fill(note)
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await editor.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 390, height: 844 })
  const beforeTrash = writes
  const identity = google.locator('.identity small')
  await identity.hover()
  assert.equal(await identity.getAttribute('title'), longLabel)
  assert.equal(await google.getByText(note).count(), 0)
  await more.click()
  await accountMenu.getByRole('menuitem', { name: '查看备注' }).click()
  await modal.getByText(note, { exact: true }).waitFor()
  assert.equal(await modal.locator('input').count(), 0)
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'hidden' })
  assert.equal(writes, beforeTrash)

  await more.click()
  await accountMenu.getByRole('menuitem', { name: '查看密钥' }).click()
  await verification.waitFor()
  await verify()
  await editor.getByRole('button', { name: '隐藏密钥' }).waitFor()
  assert.equal(await secret.inputValue(), 'JBSWY3DPEHPK3PXP')
  await button('取消')
  await modal.waitFor({ state: 'hidden' })
  await more.click()
  await accountMenu.getByRole('menuitem', { name: '显示二维码' }).click()
  await verification.waitFor()
  assert.equal(await page.locator('canvas').count(), 0)
  await verify()
  const qr = page.getByRole('dialog', { name: '显示二维码' })
  await qr.getByRole('button', { name: '下载图片', disabled: false }).waitFor()
  const image = await qr.locator('canvas').evaluate((canvas) => canvas.toDataURL().split(',')[1])
  await button('关闭')
  await modal.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('canvas').count(), 0)
  await button('添加账户')
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'export.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64'),
  })
  await show('账户已存在')
  await button('取消')
  await modal.waitFor({ state: 'hidden' })
  assert.equal(writes, beforeTrash)
  console.log('已验证主密码错误与重试、密钥显隐和复制、保留密钥编辑、单条二维码回读')

  for (const issuer of ['Google', 'Work', 'Home']) {
    await page.locator('.account').filter({ hasText: issuer }).getByRole('button', { name: /更多操作/ }).click()
    await accountMenu.getByRole('menuitem', { name: '移入回收站' }).click()
    await modal.getByRole('button', { name: '删除', exact: true }).click()
    await modal.waitFor({ state: 'hidden' })
  }
  await go('回收站')
  assert.equal(await page.locator('.account').count(), 3)
  const permanentDelete = page.locator('.account').filter({ hasText: 'Google' }).getByRole('button', { name: /永久删除/ })
  await permanentDelete.click()
  await button('取消')
  assert.equal(writes, beforeTrash + 3)
  await permanentDelete.click()
  const pausedDelete = pauseNextWrite()
  await modal.getByRole('button', { name: '永久删除', exact: true }).click()
  await pausedDelete.started
  const deleting = modal.getByRole('button', { name: '删除中…' })
  await deleting.waitFor()
  assert.equal(await deleting.isDisabled(), true)
  pausedDelete.release()
  await modal.waitFor({ state: 'hidden' })
  assert.equal(writes, beforeTrash + 4)
  assert.equal(await page.locator('.account').count(), 2)

  await page.getByRole('searchbox', { name: '搜索账户' }).fill('Work')
  await button('清空回收站')
  await modal.getByText('将永久删除回收站中的 2 个账户。', { exact: false }).waitFor()
  await modal.getByRole('button', { name: '清空回收站', exact: true }).click()
  await modal.waitFor({ state: 'hidden' })
  await page.getByRole('searchbox', { name: '搜索账户' }).clear()
  await show('回收站为空')
  assert.equal(writes, beforeTrash + 5)
  assert.equal(Object.keys(snapshot.items).length, 2)
  assert.equal(leaked, false)
  console.log('已验证创建文件夹的加载、防重复提交和失败重试，以及回收站永久删除和清空')
  console.log('已验证文件夹批量移入、卡片收藏、下拉菜单键盘操作和弹窗固定操作栏')
  // 此合成文件由 single 分支的 createVault 和 saveVaultData 生成，结构与服务器 vault.json 一致。
  await go('导入备份')
  await modal.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('./single-vault.json', import.meta.url)))
  await fill('password', 'synthetic-import-password')
  await button('解密并预览')
  await modal.getByText('Example · demo@example.com').waitFor()
  assert.equal(writes, beforeTrash + 5)
  await button('确认导入')
  await modal.waitFor({ state: 'hidden' })
  await page.locator('.account').filter({ hasText: 'demo@example.com' }).waitFor()
  assert.equal(writes, beforeTrash + 6)
  console.log('已验证单用户加密文件在多用户版解密、预览和确认导入')
  await verifySettings(page)
  assert.equal(leaked, false)
} finally {
  await browser.close()
  await app.close()
}
