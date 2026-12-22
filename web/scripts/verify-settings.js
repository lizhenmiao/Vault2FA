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
  const openSettingsSection = async (name) => {
    if (!await settingsNav.isVisible()) await page.getByRole('link', { name: '返回设置' }).click()
    await settingsNav.getByRole('link', { name, exact: true }).click()
    await page.getByRole('main', { name, exact: true }).waitFor()
  }
  const settingsSidebar = page.locator('.settingsSidebar')
  const settingsMain = page.getByRole('main')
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
  await page.route('**/api/admin/domains', (route) =>
    route.fulfill({
      json: route.request().method() === 'GET'
        ? { enabled: false, domains: [] }
        : route.request().postDataJSON(),
    }),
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
  await settingsNav.waitFor()
  assert.equal(await settingsMain.isVisible(), false)
  await fits()
  await openSettingsSection('账号信息')
  await page.getByRole('button', { name: '复制邮箱' }).waitFor()
  assert.equal(await settingsNav.isVisible(), false)
  await page.goBack()
  await settingsNav.waitFor()
  await openSettingsSection('外观偏好')
  await page.keyboard.press('Tab')
  await lock.locator('.lockHint').waitFor()
  await page.keyboard.press('Escape')
  await lock.locator('.lockHint').waitFor({ state: 'hidden' })
  await click('深色')
  await feedback('外观已切换为深色')
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true)
  await choose('账户视图', '列表')
  assert.equal(await page.evaluate(() => localStorage.getItem('vault-layout')), 'list')
  await openSettingsSection('安全设置')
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
  await openSettingsSection('外观偏好')
  await click('浅色')
  await feedback('设置未保存', true)
  assert.equal(await page.getByRole('button', { name: '深色' }).getAttribute('aria-pressed'), 'true')
  await fits()

  await openSettingsSection('设备与会话')
  await click('重新加载')
  await click('退出所有设备')
  await click('取消')
  await click('撤销')
  await feedback('已撤销该设备')
  await openSettingsSection('安全设置')
  await click('更换恢复码')
  await page.getByLabel('当前主密码', { exact: true }).fill('test-master-password')
  await click('生成新恢复码')
  await page.getByRole('heading', { name: '保存恢复码' }).waitFor()
  await click('返回修改')
  assert.equal(await page.locator('.recovery').count(), 0)
  await click('取消')
  await click('修改主密码')
  const current = page.getByLabel('当前主密码', { exact: true })
  await current.fill('invalid-test-password')
  await page.getByLabel('新主密码', { exact: true }).fill('test-master-updated')
  await page.getByLabel('确认新主密码', { exact: true }).fill('test-master-updated')
  await click('保存新密码')
  await feedback('当前主密码无法解锁', true)
  await current.fill('test-master-password')
  await click('保存新密码')
  await feedback('主密码已更新')
  assert.equal(await page.getByRole('dialog').count(), 0)
  await openSettingsSection('数据与同步')
  await click('立即同步')
  await feedback('同步完成')
  await page.locator('.notice').waitFor({ state: 'hidden' })

  const navElement = await page.locator('.settingsNav').elementHandle()
  await openSettingsSection('用户与注册')
  await choose('注册策略', '关闭注册')
  await feedback('无法修改注册策略', true)
  assert.equal(await select('注册策略').textContent(), '开放注册')
  await choose('注册策略', '仅限邀请')
  await feedback('注册策略已设为仅限邀请')
  await page.getByLabel('仅允许名单中的邮箱域名注册').check()
  await click('保存白名单')
  await page.getByText('启用前请至少添加一个邮箱域名').waitFor()
  await page.getByLabel('添加邮箱域名').fill('EXAMPLE.COM,example.com')
  await click('保存白名单')
  await feedback('邮箱域名白名单已保存')
  assert.equal(await page.locator('.domainList li').count(), 1)
  await fits()
  await click('生成一次性邀请码')
  await feedback('一次性邀请码已生成')
  assert.ok(!(await page.locator('.notice').textContent()).includes('sample-invite'))
  await click('撤销全部会话')
  await click('取消')
  await click('停用并撤销会话')
  await click('确认停用')
  await feedback('账号已停用')
  await click('启用')
  await feedback('账号已启用')

  await openSettingsSection('服务图标')
  assert.equal(await navElement.evaluate((element) => element.isConnected), true)
  const addIcon = page.getByRole('button', { name: '添加图标' })
  await page.locator('.brandCatalogTitle button:enabled').waitFor()
  await addIcon.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)))
  assert.equal(await addIcon.evaluate((node) => getComputedStyle(node).color), 'rgb(255, 255, 255)')
  assert.equal(await settingsNav.isVisible(), false)
  await addIcon.click()
  await page.getByRole('dialog').getByRole('heading', { name: '添加服务图标' }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await fits()

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 320, height: 650 })
  await fits()
  for (const section of ['账号信息', '安全设置', '外观偏好', '数据与同步', '用户与注册']) {
    await openSettingsSection(section)
    await fits()
  }
  await page.getByRole('link', { name: '返回设置' }).click()
  await page.setViewportSize({ width: 1280, height: 800 })
  await settingsMain.waitFor()
  const desktopSidebar = await settingsSidebar.boundingBox()
  const desktopContent = await settingsMain.boundingBox()
  assert.ok(desktopSidebar.x + desktopSidebar.width <= desktopContent.x, '桌面导航应在内容左侧')
  assert.equal(await settingsSidebar.evaluate((element) => getComputedStyle(element).position), 'sticky')
  await openSettingsSection('用户与注册')
  await page.waitForURL('**/settings/users')
  await page.goBack()
  await page.waitForURL('**/settings')
  assert.equal(await settingsNav.getByRole('link', { name: '账号信息' }).getAttribute('aria-current'), 'page')
  await openSettingsSection('数据与同步')
  await click('导入备份')
  const file = page.getByLabel('备份文件', { exact: true })
  const spacing = await file.evaluate((input) => {
    const style = getComputedStyle(input)
    const button = getComputedStyle(input, '::file-selector-button')
    const height = parseFloat(button.lineHeight) + parseFloat(button.paddingTop) + parseFloat(button.paddingBottom)
    return [parseFloat(style.paddingTop), input.clientHeight - height - parseFloat(style.paddingTop)]
  })
  assert.ok(spacing[0] > 0 && Math.abs(spacing[0] - spacing[1]) <= 1, '文件选择按钮应上下居中')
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
  console.log('已验证设置侧栏与移动端分级导航、路由返回、偏好保存、管理操作、同步反馈和表单提交值')
}
