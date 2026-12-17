import * as Dialog from '@radix-ui/react-dialog'
import { useEffect, useRef, useState, type FormEventHandler, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from './Button'

interface BaseModalProps {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children?: ReactNode
  footer?: ReactNode
  error?: string
  onSubmit?: FormEventHandler<HTMLFormElement>
  autoComplete?: string
  compact?: boolean
  busy?: boolean
  fullscreen?: boolean
  closeLabel?: string
}

/** 统一弹窗的焦点、标题、正文与按需显示的操作栏。长内容只在正文滚动。 */
export function BaseModal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  error,
  onSubmit,
  autoComplete,
  compact = false,
  busy = false,
  fullscreen = false,
  closeLabel = '关闭',
}: BaseModalProps) {
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const opener = useRef<HTMLElement | null>(null)

  // 软键盘会缩小可视视口，按可视高度收缩正文，让操作栏留在键盘上方。
  useEffect(() => {
    const viewport = window.visualViewport
    if (!open || !overlay || !viewport) return
    const resize = () => {
      overlay.style.setProperty('--modal-viewport-height', `${viewport.height}px`)
      overlay.style.setProperty('--modal-viewport-top', `${viewport.offsetTop}px`)
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
    }
  }, [open, overlay])

  const layout = (
    <>
      <header className="modalHeader">
        <div className="min-w-0">
          <Dialog.Title ref={heading} tabIndex={-1}>{title}</Dialog.Title>
          {description && <Dialog.Description>{description}</Dialog.Description>}
        </div>
        <Dialog.Close asChild>
          <Button variant="icon" type="button" aria-label={closeLabel} disabled={busy}>
            <X aria-hidden />
          </Button>
        </Dialog.Close>
      </header>
      {children && <div className="modalBody">{children}</div>}
      {(footer || error) && (
        <footer className="modalFooter">
          {error && <p className="modalError" role="alert">{error}</p>}
          {footer}
        </footer>
      )}
    </>
  )

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next && !busy) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay
          ref={setOverlay}
          className={fullscreen ? 'modalOverlay modalFullscreen' : 'modalOverlay'}
          inert={!open}
          style={open ? undefined : { pointerEvents: 'none' }}
        >
          <Dialog.Content
            ref={panel}
            className="modalPanel"
            data-compact={compact || undefined}
            aria-modal={open || undefined}
            inert={!open}
            {...(description ? {} : { 'aria-describedby': undefined })}
            onOpenAutoFocus={(event) => {
              const active = document.activeElement
              if (active instanceof HTMLElement && active !== document.body) opener.current = active
              event.preventDefault()
              const target = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? heading.current
              target?.focus({ preventScroll: true })
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (document.activeElement === document.body && opener.current?.isConnected) {
                opener.current.focus({ preventScroll: true })
              }
            }}
          >
            {onSubmit ? (
              <form className="modalLayout" onSubmit={onSubmit} autoComplete={autoComplete}>
                {layout}
              </form>
            ) : (
              <div className="modalLayout">{layout}</div>
            )}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
