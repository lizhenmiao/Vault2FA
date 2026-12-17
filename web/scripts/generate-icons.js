import sharp from 'sharp'
import pngToIco from 'png-to-ico'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const path = (name) => fileURLToPath(new URL('../public/' + name, import.meta.url))
const key = (size) => sharp(path('vault2fa.svg'), { density: 1024 }).resize(size, size)
const ICON_BACKGROUND = '#1954ff'

// 安装图标填满方形画布，交由系统按设备样式裁切。
const appIcon = (size) => key(size).flatten({ background: ICON_BACKGROUND }).png().toBuffer()

for (const size of [192, 512]) {
  const icon = await appIcon(size)
  await Promise.all([
    writeFile(path(`icon-${size}.png`), icon),
    writeFile(path(`icon-maskable-${size}.png`), icon),
  ])
}
await writeFile(path('apple-touch-icon.png'), await appIcon(180))
const icons = await Promise.all([16, 32, 48].map((size) => key(size).png().toBuffer()))
await writeFile(path('favicon.ico'), await pngToIco(icons))
