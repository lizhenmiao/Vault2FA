import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

/** 设置项共用图标与说明列，窄屏下操作可换行。 */
export function SettingRow({ icon: Icon, title, detail, children }: {
  icon: LucideIcon
  title: string
  detail?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="settingRow">
      <Icon size={20} aria-hidden />
      <div className="settingCopy">
        <strong>{title}</strong>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </div>
  )
}
