import { strict as assert } from 'node:assert'

/** 复用已解锁的合成保险库。所有管理操作由浏览器拦截，不连接真实服务。 */
export async function verifySettings(page) {
  const select = (name) => page.getByRole('combobox', { name, exact: true })
  const choose = async (name, option) => {
    await select(name).click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  const feedback = (text, error = false) =>
    page
      .locator('.notice[role=' + (error ? 'alert' : 'status') + ']')
      .filter({ hasText: text })
      .waitFor()
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const settingsNav = page.getByRole('navigation', { name: '设置分区' })
  const openSettingsSection = (name) => settingsNav.getByRole('link', { name, exact: true }).click()
  const settingsSidebar = page.locator('.settingsSidebar')
  const settingsMain = page.getByRole('main', { name: '设置' })
  const fits = async () =>
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    )

  await page.route('**/api/devices', (r) =>
    r.fulfill({
      json: [{ id: 'other', name: '测试设备', current: false, expires: '2030-01-01' }],
    }),
  )
  await page.route('**/api/devices/other', (r) => r.fulfill({ json: true }))
  await page.route(
    '**/api/devices',
    (r) => r.fulfill({ status: 503, json: { error: '请稍后重试' } }),
    { times: 1 },
  )
  await page.route('**/api/password', (r) =>
    r.request().postDataJSON().old === 'test-login-password'
      ? r.fulfill({ json: true })
      : r.fulfill({ status: 403, json: { error: '当前登录密码错误' } }),
  )
  await page.route('**/api/admin/users', (r) =>
    r.fulfill({
      json: [{ id: 'second', email: 'second@example.com', disabled: false, admin: false }],
    }),
  )
  await page.route('**/api/admin/users/second', (r) => r.fulfill({ json: true }))
  await page.route('**/api/admin/policy', (r) =>
    r.request().postDataJSON().mode === 'closed'
      ? r.fulfill({ status: 403, json: { error: '无法修改注册策略' } })
      : r.fulfill({ json: true }),
  )
  await page.route('**/api/admin/invite', (r) => r.fulfill({ json: 'sample-invite' }))
  await page.route('**/api/admin/brand-icons', (r) => r.fulfill({ json: [] }))
  await page.route('**/api/admin/brand-sources', (r) => r.fulfill({ json: [] }))

  const lock = page.getByRole('button', { name: '锁定保险库' })
  await lock.hover()
  await lock.locator('.lockHint').waitFor()
  await click('导航')
  const lastSync = page.locator('.syncTime time')
  await lastSync.waitFor()
  const previousSync = await lastSync.getAttribute('datetime')
  await page.route(
    /\/api\/vault\?after=/,
    (r) => r.fulfill({ status: 503, json: { error: '同步测试暂时失败' } }),
    { times: 1 },
  )
  await click('立即同步')
  await feedback('同步测试暂时失败', true)
  assert.equal(await lastSync.getAttribute('datetime'), previousSync)
  await click('重试同步')
  await feedback('同步完成')
  assert.notEqual(await lastSync.getAttribute('datetime'), previousSync)

  await page.locator('a[href="/settings"]').click()
  const mobileSidebar = await settingsSidebar.boundingBox()
  const mobileContent = await settingsMain.boundingBox()
  assert.ok(mobileSidebar.y + mobileSidebar.height <= mobileContent.y, '窄屏导航应在内容上方')
  assert.equal(await settingsNav.evaluate((element) => getComputedStyle(element).display), 'flex')
  await fits()
  await settingsNav.getByRole('link', { name: '服务图标' }).focus()
  await page.keyboard.press('Tab')
  await lock.locator('.lockHint').waitFor()
  await page.keyboard.press('Escape')
  await lock.locator('.lockHint').waitFor({ state: 'hidden' })
  await click('重新加载')
  await choose('外观', '深色')
  await feedback('外观已切换为深色')
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true)
  await choose('自动锁定', '15 分钟')
  await feedback('自动锁定已设为 15 分钟')
  assert.equal(await page.evaluate(() => localStorage.getItem('lock:test-id')), '15')

  await page.evaluate(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'theme' || key.startsWith('lock:'))
        throw new DOMException('拒绝访问', 'SecurityError')
      return save.call(this, key, value)
    }
  })
  await choose('自动锁定', '30 分钟')
  await feedback('设置未保存', true)
  assert.equal(await select('自动锁定').textContent(), '15 分钟')
  await choose('外观', '浅色')
  await feedback('设置未保存', true)
  assert.equal(await select('外观').textContent(), '深色')
  await fits()

  await click('撤销')
  await feedback('已撤销该设备')
  const oldPassword = page.getByLabel('当前登录密码')
  await oldPassword.fill('invalid-test-password')
  await page.getByLabel('新登录密码').fill('new-test-password')
  await click('保存新密码')
  await feedback('当前登录密码错误', true)
  await oldPassword.fill('test-login-password')
  await click('保存新密码')
  await feedback('登录密码已更新')
  assert.equal(await oldPassword.inputValue(), '')
  await click('立即同步')
  await feedback('同步完成')
  await page.locator('.notice').waitFor({ state: 'hidden' })

  const navElement = await settingsNav.elementHandle()
  await openSettingsSection('用户与注册')
  await choose('注册策略', '关闭注册')
  await feedback('无法修改注册策略', true)
  assert.equal(await select('注册策略').textContent(), '开放注册')
  await choose('注册策略', '仅限邀请')
  await feedback('注册策略已设为仅限邀请')
  await click('生成一次性邀请码')
  await feedback('一次性邀请码已生成')
  assert.ok(!(await page.locator('.notice').textContent()).includes('sample-invite'))
  await click('停用并撤销会话')
  await feedback('账号已停用')
  await click('启用')
  await feedback('账号已启用')

  await openSettingsSection('服务图标')
  assert.equal(await navElement.evaluate((element) => element.isConnected), true)
  const addIcon = page.getByRole('button', { name: '添加图标' })
  await addIcon.waitFor()
  assert.equal(await addIcon.evaluate((node) => getComputedStyle(node).color), 'rgb(255, 255, 255)')
  assert.equal(
    await settingsNav.getByRole('link', { name: '服务图标' }).getAttribute('aria-current'),
    'page',
  )
  await addIcon.click()
  await page.getByRole('dialog').getByRole('heading', { name: '添加服务图标' }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await fits()

  await openSettingsSection('个人设置')
  await page.setViewportSize({ width: 1280, height: 800 })
  const desktopSidebar = await settingsSidebar.boundingBox()
  const desktopContent = await settingsMain.boundingBox()
  assert.ok(desktopSidebar.x + desktopSidebar.width <= desktopContent.x, '桌面导航应在内容左侧')
  assert.equal(await settingsSidebar.evaluate((element) => getComputedStyle(element).position), 'sticky')
  await openSettingsSection('用户与注册')
  await page.waitForURL('**/settings/users')
  await page.goBack()
  await page.waitForURL('**/settings')
  assert.equal(await settingsNav.getByRole('link', { name: '个人设置' }).getAttribute('aria-current'), 'page')
  await click('导入备份')
  await select('备份来源').press('Enter')
  await page.getByRole('listbox').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('listbox').waitFor({ state: 'hidden' })
  assert.equal(await page.getByRole('dialog').isVisible(), true)
  await choose('解密方式', '备份对应的恢复码')
  assert.equal(
    await page
      .getByRole('dialog')
      .locator('form')
      .evaluate((f) => new FormData(f).get('method')),
    'recovery',
  )
  await fits()
  console.log('已验证设置侧栏与顶部切换、路由返回、偏好保存、管理操作、同步反馈和表单提交值')
}
