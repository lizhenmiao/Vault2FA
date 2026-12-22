// 分区定义同时用于路由、侧栏和移动端目录，权限在路由与目录中同时检查。
import { CircleUserRound, Database, Image, MonitorSmartphone, Palette, ShieldCheck, UsersRound } from 'lucide-react'
import { AccountSettings, AppearanceSettings, DataSettings, DeviceSettings, SecuritySettings } from './SettingsPage'
import { UserManagementPage } from './UserManagementPage'
import { BrandCatalogPage } from './BrandCatalogPage'

export const PERSONAL_SECTIONS = [
  { path: 'account', title: '账号信息', icon: CircleUserRound, page: AccountSettings },
  { path: 'security', title: '安全设置', icon: ShieldCheck, page: SecuritySettings },
  { path: 'devices', title: '设备与会话', icon: MonitorSmartphone, page: DeviceSettings },
  { path: 'appearance', title: '外观偏好', icon: Palette, page: AppearanceSettings },
  { path: 'data', title: '数据与同步', icon: Database, page: DataSettings },
]
export const ADMIN_SECTIONS = [
  { path: 'users', title: '用户与注册', icon: UsersRound, page: UserManagementPage },
  { path: 'icons', title: '服务图标', icon: Image, page: BrandCatalogPage },
]
