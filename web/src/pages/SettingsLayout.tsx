import { useLayoutEffect } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Brand } from '@/components/Brand'
import { LockVaultButton } from '@/components/LockVaultButton'
import { useVault } from '@/hooks/useVault'

/** 设置分区共用页头和导航，保留管理员分区的直达地址。 */
export function SettingsLayout() {
  const { user, lock } = useVault()
  const { pathname } = useLocation()

  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <main className={user?.admin ? 'settingsPage settingsPageWide' : 'settingsPage'}>
      <header className="spread settingsHeader">
        <Link className="line" to="/vault">
          <ArrowLeft size={18} aria-hidden="true" />
          返回保险库
        </Link>
        <Brand />
        <LockVaultButton onLock={lock} />
      </header>
      <h1>设置</h1>
      <p>{user?.email}</p>
      {user?.admin && (
        <nav className="settingsNav" aria-label="设置分区">
          <NavLink to="/settings" end>
            个人设置
          </NavLink>
          <NavLink to="/settings/users">用户与注册</NavLink>
          <NavLink to="/settings/icons">服务图标</NavLink>
        </nav>
      )}
      <div className="settingsContent">
        <Outlet />
      </div>
    </main>
  )
}
