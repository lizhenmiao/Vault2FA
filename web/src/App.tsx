import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useVault } from './hooks/useVault'
import { VaultProvider } from './hooks/VaultProvider'
import { VaultPage } from './pages/VaultPage'
import { SettingsPage } from './pages/SettingsPage'
import { SettingsLayout } from './pages/SettingsLayout'
import { UserManagementPage } from './pages/UserManagementPage'
import { BrandCatalogPage } from './pages/BrandCatalogPage'
import { BrandCatalogProvider } from './hooks/BrandCatalogProvider'
import { AuthPage } from './pages/AuthPage'
import { useEffect } from 'react'
import './vault.css'
import { applyTheme } from '@/utils/theme'

function RoutesBySession() {
  const { loading, user, unlocked } = useVault()
  if (loading) return <div className="gate">正在加载 Vault2FA…</div>
  if (!user)
    return (
      <Routes>
        <Route path="/login" element={<AuthPage />} />
        <Route path="*" element={<Navigate replace to="/login" />} />
      </Routes>
    )
  if (!unlocked) return <AuthPage key={user?.id ?? 'public'} />
  return (
    <BrandCatalogProvider key={user.id} user={user}>
      <Routes>
        <Route path="/settings" element={<SettingsLayout />}>
          <Route index element={<SettingsPage />} />
          <Route
            path="users"
            element={user.admin ? <UserManagementPage /> : <Navigate replace to="/settings" />}
          />
          <Route
            path="icons"
            element={user.admin ? <BrandCatalogPage /> : <Navigate replace to="/settings" />}
          />
        </Route>
        <Route path="/vault" element={<VaultPage />} />
        <Route path="*" element={<Navigate replace to="/vault" />} />
      </Routes>
    </BrandCatalogProvider>
  )
}

export default function App() {
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    applyTheme()
    mq.addEventListener('change', applyTheme)
    return () => mq.removeEventListener('change', applyTheme)
  }, [])
  if (!window.crypto?.subtle)
    return <div className="gate">请使用 HTTPS 或 localhost 打开 Vault2FA</div>
  return (
    <BrowserRouter>
      <VaultProvider>
        <RoutesBySession />
      </VaultProvider>
    </BrowserRouter>
  )
}
