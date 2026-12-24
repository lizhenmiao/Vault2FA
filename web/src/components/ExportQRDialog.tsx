import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { BaseModal } from '@/components/ui/BaseModal'
import { VerifyMasterDialog } from './VerifyMasterDialog'
import { generateOTPAuthURI, type Account } from '@/totp'

interface Props {
  account: Account
  onClose: () => void
}

/** 通过本机验证后才挂载画布，关闭或锁定时销毁二维码。 */
export function ExportQRDialog({ account, onClose }: Props) {
  const [verified, setVerified] = useState(false)
  if (!verified) {
    return (
      <VerifyMasterDialog
        purpose="显示二维码" onClose={onClose} onVerified={() => setVerified(true)}
      />
    )
  }
  return <AccountQR account={account} onClose={onClose} />
}

function AccountQR({ account, onClose }: Props) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!canvas) return
    let active = true
    async function draw(target: HTMLCanvasElement) {
      try {
        setReady(false)
        setError('')
        await QRCode.toCanvas(target, generateOTPAuthURI(account), { width: 320, margin: 4 })
        if (active) setReady(true)
      } catch {
        if (active) setError('生成二维码失败，请检查账户信息')
      }
    }
    void draw(canvas)
    return () => {
      active = false
      canvas.width = 0
    }
  }, [account, canvas])

  function download() {
    if (!canvas || !ready) return
    const link = document.createElement('a')
    link.download = 'totp.png'
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  return (
    <BaseModal
      open compact onClose={onClose} title="显示二维码" error={error}
      description="用 Google Authenticator 或其他验证器扫码添加，核对两端验证码。"
      footer={
        <Button type="button" variant="secondary" onClick={download} disabled={!ready}>
          <Download aria-hidden />
          下载图片
        </Button>
      }
    >
      <div className="fields">
        <div className="wrap-anywhere">
          <strong>{account.issuer}</strong>
          <p>{account.label}</p>
        </div>
        <canvas ref={setCanvas} aria-label="账户二维码" className="mx-auto h-auto max-w-full rounded-lg bg-white" />
        <p>二维码包含完整密钥，请勿分享或上传图片。</p>
      </div>
    </BaseModal>
  )
}
