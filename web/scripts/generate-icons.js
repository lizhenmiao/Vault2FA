import sharp from 'sharp'
import pngToIco from 'png-to-ico'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const path = (name) => fileURLToPath(new URL('../public/' + name, import.meta.url))
const key = (size) => sharp(path('vault2fa.svg'), { density: 1024 }).resize(size, size)
for (const size of [192, 512]) {
  await key(size)
    .png()
    .toFile(path('icon-' + size + '.png'))
  await key(size)
    .flatten({ background: '#1954ff' })
    .png()
    .toFile(path('icon-maskable-' + size + '.png'))
}
await key(180).flatten({ background: '#1954ff' }).png().toFile(path('apple-touch-icon.png'))
const icons = await Promise.all([16, 32, 48].map((size) => key(size).png().toBuffer()))
await writeFile(path('favicon.ico'), await pngToIco(icons))
