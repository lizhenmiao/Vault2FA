/** 首页与外观设置共享本机显示偏好。 */
const LAYOUT_KEY = 'vault-layout'

type Layout = 'grid' | 'list'

export function readLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

export function saveLayout(layout: Layout) {
  localStorage.setItem(LAYOUT_KEY, layout)
}
