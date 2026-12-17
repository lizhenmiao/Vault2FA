import { useCallback, useEffect, useId, useRef, useState } from 'react'

/** 保留关闭中的内容，直到退场结束。减少动态效果时立即卸载。 */
export function useOverlay<T>() {
  const instance = useId()
  const nextKey = useRef(0)
  const [overlay, setOverlay] = useState<{ value: T; open: boolean; key: string }>()
  // 同页的弹窗和 Toast 可以同时退场，给每组弹层单独的 React 键前缀。
  const show = (value: T) => setOverlay({ value, open: true, key: `${instance}-${++nextKey.current}` })
  const close = useCallback(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setOverlay((current) =>
      current?.open ? (reduceMotion ? undefined : { ...current, open: false }) : current,
    )
  }, [])
  useEffect(() => {
    if (!overlay || overlay.open) return
    const timer = window.setTimeout(() => {
      setOverlay((current) => (current === overlay ? undefined : current))
    }, 150)
    return () => window.clearTimeout(timer)
  }, [overlay])

  return { value: overlay?.value, open: overlay?.open ?? false, key: overlay?.key, show, close }
}
