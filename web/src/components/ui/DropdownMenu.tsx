import * as Radix from '@radix-ui/react-dropdown-menu'
import type { ReactElement, ReactNode } from 'react'

interface DropdownMenuProps {
  trigger: ReactElement
  children: ReactNode
  onCloseAutoFocus?: (event: Event) => void
}

/** 轻量操作菜单沿触发按钮定位，并在靠近视口边缘时自动换向。 */
export function DropdownMenu({ trigger, children, onCloseAutoFocus }: DropdownMenuProps) {
  return (
    <Radix.Root modal={false}>
      <Radix.Trigger asChild>{trigger}</Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          className="actionMenu"
          align="end"
          sideOffset={6}
          collisionPadding={10}
          hideWhenDetached
          onCloseAutoFocus={onCloseAutoFocus}
          loop
        >
          {children}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  )
}

/** 菜单项共享键盘高亮和危险操作样式。 */
export function DropdownMenuItem({
  children,
  onSelect,
  destructive,
}: {
  children: ReactNode
  onSelect: () => void
  destructive?: boolean
}) {
  return (
    <Radix.Item className="actionMenuItem" onSelect={onSelect} data-destructive={destructive}>
      {children}
    </Radix.Item>
  )
}
