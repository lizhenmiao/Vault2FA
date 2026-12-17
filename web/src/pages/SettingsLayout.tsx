import { useLayoutEffect } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { ArrowLeft, Image, Settings2, UsersRound } from 'lucide-react'
import { Brand } from '@/components/Brand'
import { LockVaultButton } from '@/components/LockVaultButton'
import { useVault } from '@/hooks/useVault'

/** 分区共用一组路由链接，桌面为左侧栏，手机为顶部导航。 */
export function SettingsLayout() {
  const { user, lock } = useVault()
  const { pathname } = useLocation()

  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="workspace settingsWorkspace">
      <aside className="settingsSidebar">
        <Brand />
        <Link className="sideNavLink settingsBack" to="/vault">
          <ArrowLeft size={18} aria-hidden="true" />
          返回保险库
        </Link>
        <nav className="settingsNav" aria-label="设置分区" data-personal-only={!user?.admin || undefined}>
          <NavLink to="/settings" end className="sideNavLink">
            <Settings2 size={18} aria-hidden="true" />
            个人设置
          </NavLink>
          {user?.admin && (
            <>
              <NavLink to="/settings/users" className="sideNavLink">
                <UsersRound size={18} aria-hidden="true" />
                用户与注册
              </NavLink>
              <NavLink to="/settings/icons" className="sideNavLink">
                <Image size={18} aria-hidden="true" />
                服务图标
              </NavLink>
            </>
          )}
        </nav>
      </aside>
      <main className={user?.admin ? 'settingsPage settingsPageWide' : 'settingsPage'} aria-labelledby="settings-title">
        <header className="spread settingsHeader">
          <div className="min-w-0">
            <h1 id="settings-title">设置</h1>
            <p>{user?.email}</p>
          </div>
          <LockVaultButton onLock={lock} />
        </header>
        <div className="settingsContent">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
