// Writes the package.json of @osnova-cpq/visual-resolver next to the wasm-pack output and copies README, LICENSE, NOTICE, CHANGELOG, SECURITY.
import { readFileSync, writeFileSync, copyFileSync, rmSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SDK_SCOPE, SDK_LICENSE, SDK_NODE_ENGINE, SDK_MIRROR_REPO } from './identity.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..', '..')
const cargo = readFileSync(join(here, '..', 'Cargo.toml'), 'utf8')
const version = /^version = "([^"]+)"/m.exec(cargo)[1]
const pkg = {
  name: `${SDK_SCOPE}/visual-resolver`,
  version,
  description: 'Resolve a configuration to visual operations (SVG layers, colours, text; glTF nodes and variants) from an Osnova catalog document. Deterministic; runs in the browser.',
  type: 'module',
  main: './visual_resolver_web.js',
  module: './visual_resolver_web.js',
  types: './visual_resolver_entry.d.ts',
  // "node" reads the Wasm bytes itself (Node's fetch refuses file://); everything else (browsers, bundlers, Workers) gets the web entry
  exports: {
    '.': {
      types: './visual_resolver_entry.d.ts',
      node: './visual_resolver_node.js',
      default: './visual_resolver_web.js',
    },
    './visual_resolver_bg.wasm': {
      types: './visual_resolver_bg.wasm.d.ts',
      default: './visual_resolver_bg.wasm',
    },
    './package.json': './package.json',
  },
  engines: {
    node: SDK_NODE_ENGINE,
  },
  repository: {
    type: 'git',
    url: `${SDK_MIRROR_REPO}.git`,
    directory: 'packages/visual-manifest/npm/pkg',
  },
  homepage: 'https://docs.osnovacpq.com/docs',
  bugs: `${SDK_MIRROR_REPO}/issues`,
  keywords: ['osnova', 'cpq', 'pictures', 'wasm'],
  sideEffects: false,
  files: [
    'visual_resolver_bg.wasm',
    'visual_resolver.js',
    'visual_resolver_web.js',
    'visual_resolver_node.js',
    'visual_resolver_entry.d.ts',
    'visual_resolver.d.ts',
    'visual_resolver_bg.wasm.d.ts',
    'README.md',
    'LICENSE',
    'NOTICE',
    'CHANGELOG.md',
    'SECURITY.md',
  ],
  license: SDK_LICENSE,
  private: false,
}
writeFileSync(join(here, 'pkg', 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
copyFileSync(join(here, 'README.md'), join(here, 'pkg', 'README.md'))
for (const entry of ['visual_resolver_web.js', 'visual_resolver_node.js', 'visual_resolver_entry.d.ts']) {
  copyFileSync(join(here, 'entry', entry), join(here, 'pkg', entry))
}
for (const docFile of ['LICENSE', 'NOTICE', 'CHANGELOG.md', 'SECURITY.md']) {
  const src = join(repoRoot, docFile)
  if (existsSync(src)) {
    copyFileSync(src, join(here, 'pkg', docFile))
  }
}
rmSync(join(here, 'pkg', '.gitignore'), { force: true })
rmSync(join(here, 'pkg-node', '.gitignore'), { force: true })
