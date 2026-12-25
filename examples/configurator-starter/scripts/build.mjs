// SPDX-License-Identifier: Apache-2.0
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const dist = join(root, 'dist')

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

await build({
  entryPoints: [join(root, 'src/main.tsx')],
  bundle: true,
  format: 'esm',
  target: ['es2022'],
  outfile: join(dist, 'app.js'),
  jsx: 'automatic',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
})

cpSync(join(root, 'index.html'), join(dist, 'index.html'))
cpSync(join(root, 'embed.html'), join(dist, 'embed.html'))
cpSync(join(root, 'sample'), join(dist, 'sample'), { recursive: true })

console.log(`Built configurator-starter to ${dist}`)
