import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Button } from '@/components/ui/Button'
import { BaseModal } from '@/components/ui/BaseModal'
import { generateOTPAuthURI } from '@/totp'
import type { Account } from '@/totp/types'
import { Download } from 'lucide-react'

interface ExportQRDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  account: Account | null
}

export function ExportQRDialog({ open, onOpenChange, account }: ExportQRDialogProps) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string>('')

  useEffect(() => {
    if (!open || !account || !canvas) {
      return
    }

    const generateQR = async () => {
      try {
        setReady(false)
        setError('')
        const uri = generateOTPAuthURI({
          issuer: account.issuer,
          label: account.label,
          secret: account.secret,
          algorithm: account.algorithm,
          digits: account.digits,
          period: account.period,
        })

        await QRCode.toCanvas(canvas, uri, {
          width: 300,
          margin: 4,
          color: {
            dark: '#000000',
            light: '#FFFFFF',
          },
        })
        setReady(true)
      } catch (err) {
        setError(err instanceof Error ? err.message : '生成二维码失败')
      }
    }

    generateQR()
  }, [open, account, canvas])

  const handleDownload = () => {
    if (!canvas || !account || !ready) return

    const url = canvas.toDataURL('image/png')
    const link = document.createElement('a')
    link.download = `${account.issuer}-${account.label}.png`
    link.href = url
    link.click()
  }

  if (!account) return null

  return (
    <BaseModal
      open={open}
      onClose={() => onOpenChange(false)}
      title="导出二维码"
      description="扫描此二维码可将账户导入其他 2FA 应用。"
      error={error}
      footer={
        <Button type="button" variant="primary" onClick={handleDownload} disabled={!ready}>
          <Download aria-hidden />
          下载图片
        </Button>
      }
    >
      <div className="space-y-4">
        {/* 账户信息 */}
        <div className="bg-muted p-3 rounded-md">
          <div className="font-medium">{account.issuer}</div>
          <div className="text-sm text-muted-foreground">{account.label}</div>
        </div>

        {/* 二维码 */}
        <div className="flex justify-center bg-white p-4 rounded-lg">
          <canvas ref={setCanvas} style={{ maxWidth: '100%', height: 'auto' }} />
        </div>

        {/* 警告 */}
        <div className="text-xs text-muted-foreground bg-muted p-3 rounded-md">
          ⚠️ 二维码包含敏感信息，请勿分享给他人
        </div>
      </div>

    </BaseModal>
  )
}
