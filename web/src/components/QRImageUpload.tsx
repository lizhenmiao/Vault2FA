import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useRef, useState } from 'react'
import QrScanner from 'qr-scanner'
import { Image } from 'lucide-react'

interface Props {
  onScan: (value: string) => void
  onError: (message: string) => void
  pending?: (busy: boolean) => void
}

/** 直接从本地文件解码。尝试等比缩小大截图，失败后回退到原分辨率。 */
async function decode(file: File) {
  if (file.size > 25 * 1024 * 1024) throw Error('图片不能超过 25 MB')
  const img = document.createElement('img')
  img.src = URL.createObjectURL(file)
  try {
    await img.decode()
    if (img.naturalWidth * img.naturalHeight > 40000000)
      throw Error('图片分辨率过大，请裁剪二维码后重试')
    const ratio = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
    const result = await QrScanner.scanImage(img, {
      returnDetailedScanResult: true,
      scanRegion:
        ratio < 1
          ? {
              downScaledWidth: Math.max(1, Math.round(img.naturalWidth * ratio)),
              downScaledHeight: Math.max(1, Math.round(img.naturalHeight * ratio)),
            }
          : undefined,
      alsoTryWithoutScanRegion: ratio < 1,
    })
    return result.data
  } finally {
    URL.revokeObjectURL(img.src)
  }
}

export function QRImageUpload({ onScan, onError, pending }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        disabled={busy}
        onChange={async (e) => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (!file || busy) return
          pending?.(true)
          setBusy(true)
          try {
            const data = await decode(file)
            if (input.current) onScan(data)
          } catch (error) {
            if (input.current)
              onError(
                error instanceof Error && error.message.startsWith('图片')
                  ? error.message
                  : '未识别到二维码，请选用清晰的原图或裁剪后重试',
              )
          } finally {
            if (input.current) {
              setBusy(false)
              pending?.(false)
            }
          }
        }}
      />
      <Button
        variant="plain"
        type="button"
        className="scan"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        <Image />
        {busy ? '正在识别…' : '从相册选择'}
      </Button>
    </>
  )
}
