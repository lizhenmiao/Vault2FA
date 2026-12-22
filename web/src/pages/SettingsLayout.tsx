import { useLayoutEffect, useRef } from 'react'
import { Link, Outlet, useLocation, useMatch } from 'react-router-dom'
import { ArrowLeft, ChevronRight, LogOut } from 'lucide-react'
import { Brand } from '@/components/Brand'
import { LockVaultButton } from '@/components/LockVaultButton'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/hooks/useToast'
import { useVault } from '@/hooks/useVault'
import { ADMIN_SECTIONS, PERSONAL_SECTIONS } from './settings-sections'

/** 设置首页在桌面展示账号信息，在手机上只展示分区目录。 */
export function SettingsLayout() {
  const { user, lock, logout, status } = useVault()
  const { toast, notify } = useToast()
  const { pathname } = useLocation()
  const path = useMatch('/settings/:section')?.params.section
  const section = [...PERSONAL_SECTIONS, ...ADMIN_SECTIONS].find((item) => item.path === path)
  const heading = useRef<HTMLHeadingElement>(null)
  const directory = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    window.scrollTo(0, 0)
    const title = directory.current?.offsetWidth ? directory.current : heading.current
    title?.focus({ preventScroll: true })
  }, [pathname])

  function group(title: string, items: typeof PERSONAL_SECTIONS) {
    return (
      <div className="settingsGroup">
        <h2>{title}</h2>
        {items.map(({ path, title, icon: Icon }) => (
          <Link key={path} to={path} className="sideNavLink"
            aria-current={(section ?? PERSONAL_SECTIONS[0]).path === path ? 'page' : undefined}>
            <Icon size={18} aria-hidden />
            {title}
            <ChevronRight className="mobileOnly" size={16} aria-hidden />
          </Link>
        ))}
      </div>
    )
  }

  return (
    <div className="workspace settingsWorkspace" data-directory={!section}>
      <aside className="settingsSidebar">
        <Brand />
        <Link className="sideNavLink settingsBack" to="/vault">
          <ArrowLeft size={18} aria-hidden />返回保险库
        </Link>
        <div className="mobileOnly spread directoryHeading">
          <h1 ref={directory} tabIndex={-1}>设置</h1>
          <LockVaultButton onLock={lock} />
        </div>
        <nav className="settingsNav" aria-label="设置分区">
          {group('个人设置', PERSONAL_SECTIONS)}
          {user?.admin && group('管理员', ADMIN_SECTIONS)}
        </nav>
        <Button variant="danger" className="settingsLogout" onClick={() => void logout()}>
          <LogOut aria-hidden />退出登录
        </Button>
      </aside>
      <main className="settingsPage" aria-labelledby="settings-title">
        <header className="spread settingsHeader">
          <Link className="mobileOnly settingsReturn" to="/settings" replace aria-label="返回设置">
            <ArrowLeft size={21} aria-hidden />
          </Link>
          <h1 ref={heading} tabIndex={-1} id="settings-title">{section?.title ?? PERSONAL_SECTIONS[0].title}</h1>
          <LockVaultButton onLock={lock} />
        </header>
        {status && <div className="feedback" role="status">{status}</div>}
        <div className="settingsContent">
          <Outlet context={notify} />
        </div>
      </main>
      {toast}
    </div>
  )
}
