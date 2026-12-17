import { useCallback, useEffect, useRef, useState } from 'react'
import QrScanner from 'qr-scanner'
import { BaseModal } from './ui/BaseModal'
import { QRImageUpload } from './QRImageUpload'

interface Props {
  open: boolean
  onClose: () => void
  onScan: (data: string) => void
}

/** 取景范围随 object-cover 的实际裁剪比例变化，为二维码留出白边。 */
function region(video: HTMLVideoElement) {
  const { videoWidth: w, videoHeight: h, clientWidth: vw, clientHeight: vh } = video
  const scale = Math.max(vw / w, vh / h)
  const extent = scale ? Math.min(400, Math.min(vw, vh) * 0.94) / scale : Math.min(w, h)
  const side = Math.round(Math.min(w, h, extent))
  const pixels = Math.min(side, 768)
  return {
    x: Math.round((w - side) / 2),
    y: Math.round((h - side) / 2),
    width: side,
    height: side,
    downScaledWidth: pixels,
    downScaledHeight: pixels,
  }
}

/** 同一轮只接收一次识别结果。选图时忽略相机回调，关闭后立即释放视频流。 */
export function QRScannerFullscreen({ open, onScan, onClose }: Props) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  const consumed = useRef(false)
  const album = useRef(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const handlers = useRef({ onScan, onClose })
  useEffect(() => {
    handlers.current = { onScan, onClose }
  }, [onScan, onClose])
  const finish = useCallback((value?: string) => {
    if (consumed.current) return
    consumed.current = true
    if (value !== undefined) handlers.current.onScan(value)
    handlers.current.onClose()
  }, [])
  useEffect(() => {
    let cancelled = false
    const element = video
    if (!open || !element) return
    let scanner: QrScanner | undefined
    let stream: MediaStream | undefined
    const release = () => {
      stream?.getTracks().forEach((track) => track.stop())
      stream = undefined
    }
    const frame = requestAnimationFrame(async () => {
      if (cancelled) return
      try {
        // 库内默认重试会吞掉 NotAllowedError，主动申请一次并保留系统错误。
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
          audio: false,
        })
        if (cancelled) {
          release()
          return
        }
        element.srcObject = stream
        scanner = new QrScanner(
          element,
          (result) => {
            if (!cancelled && !album.current) finish(result.data)
          },
          {
            returnDetailedScanResult: true,
            preferredCamera: 'environment',
            calculateScanRegion: region,
          },
        )
        scanner.setInversionMode('both')
        await scanner.start()
        if (!cancelled) setReady(true)
      } catch (err) {
        release()
        if (cancelled) return
        const name = err instanceof Error ? err.name : ''
        setError(
          name === 'NotAllowedError'
            ? '请允许摄像头权限，或从相册选择图片'
            : name === 'NotFoundError'
              ? '没有找到摄像头，请从相册选择图片'
              : '摄像头无法启动，请检查权限或从相册选择',
        )
      }
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      void scanner?.pause(true)
      scanner?.destroy()
      release()
    }
  }, [finish, open, video])
  return (
    <BaseModal
      open={open}
      fullscreen
      title="扫描二维码"
      closeLabel="关闭扫码"
      onClose={() => finish()}
      error={error}
      footer={
        <div className="scannerControls">
          <QRImageUpload
            onScan={finish}
            onError={setError}
            pending={(value) => { album.current = value }}
          />
        </div>
      }
    >
      <div className="scannerView">
        <video ref={setVideo} muted playsInline />
        <div className="finder" aria-hidden>{ready && <div className="animate-scan" />}</div>
      </div>
    </BaseModal>
  )
}
