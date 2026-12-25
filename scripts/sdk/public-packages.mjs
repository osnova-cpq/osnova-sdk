// Single source of truth for the SDK's package list and boundaries. It names nothing private: the public mirror ships it, with the
// staging and tarball gates that import it (build-mirror.mjs MIRROR_SCRIPTS); config.mjs adds what stays in the private repository.
// The scope, licence, Node floor and mirror address are in packages/visual-manifest/npm/identity.mjs.
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SDK_LICENSE, SDK_MIRROR_REPO, SDK_NODE_ENGINE, SDK_SCOPE } from '../../packages/visual-manifest/npm/identity.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = resolve(HERE, '..', '..')

export { SDK_LICENSE, SDK_MIRROR_REPO, SDK_NODE_ENGINE, SDK_SCOPE }

export const STAGING_ROOT = resolve(REPO_ROOT, 'build', 'npm')

/**
 * The exact set of packages opened under Apache-2.0.
 * Every other package in apps/*, packages/*, and root MUST remain "private": true.
 */
export const PUBLIC_PACKAGES = [
  {
    key: 'api-types',
    name: `${SDK_SCOPE}/api-types`,
    dir: 'packages/api-types',
    stageDir: resolve(STAGING_ROOT, 'api-types'),
    kind: 'ts',
    exports: {
      '.': {
        types: './dist/index.d.ts',
        default: './dist/index.js',
      },
    },
    extraDirs: ['schemas', 'openapi'],
    extraDistFiles: [
      { src: 'src/generated/validators.cjs', dest: 'dist/generated/validators.cjs' },
      { src: 'src/generated/validators.d.cts', dest: 'dist/generated/validators.d.cts' },
    ],
  },
  {
    key: 'client',
    name: `${SDK_SCOPE}/client`,
    dir: 'packages/client',
    stageDir: resolve(STAGING_ROOT, 'client'),
    kind: 'ts',
    exports: {
      '.': {
        types: './dist/index.d.ts',
        default: './dist/index.js',
      },
      './validate': {
        types: './dist/validate.d.ts',
        default: './dist/validate.js',
      },
      './locales/uk': {
        types: './dist/locales/uk.d.ts',
        default: './dist/locales/uk.js',
      },
      './format': {
        types: './dist/format.d.ts',
        default: './dist/format.js',
      },
      './dates': {
        types: './dist/dates.d.ts',
        default: './dist/dates.js',
      },
      './link': {
        types: './dist/link.d.ts',
        default: './dist/link.js',
      },
      './quote-request': {
        types: './dist/quoteRequest.d.ts',
        default: './dist/quote-request.js',
      },
      './quotes': {
        types: './dist/quotes.d.ts',
        default: './dist/quotes.js',
      },
      './resolve': {
        types: './dist/resolve.d.ts',
        default: './dist/resolve.js',
      },
    },
  },
  {
    key: 'client-react',
    name: `${SDK_SCOPE}/client-react`,
    dir: 'packages/client-react',
    stageDir: resolve(STAGING_ROOT, 'client-react'),
    kind: 'ts',
    exports: {
      '.': {
        types: './dist/index.d.ts',
        default: './dist/index.js',
      },
    },
  },
  {
    key: 'configurator',
    name: `${SDK_SCOPE}/configurator`,
    dir: 'packages/configurator',
    stageDir: resolve(STAGING_ROOT, 'configurator'),
    kind: 'element',
    exports: {
      '.': {
        types: './dist/index.d.ts',
        default: './dist/index.js',
      },
      './classic': {
        types: './dist/osnova-configurator.classic.d.ts',
        default: './dist/osnova-configurator.classic.js',
      },
    },
  },
  {
    key: 'cli',
    name: `${SDK_SCOPE}/cli`,
    dir: 'packages/cli',
    stageDir: resolve(STAGING_ROOT, 'cli'),
    kind: 'cli',
    exports: {
      '.': {
        types: './dist/index.d.ts',
        default: './dist/index.js',
      },
    },
    bin: {
      osnova: './bin/osnova.js',
    },
  },
  {
    key: 'visual-resolver',
    name: `${SDK_SCOPE}/visual-resolver`,
    dir: 'packages/visual-manifest',
    stageDir: resolve(REPO_ROOT, 'packages', 'visual-manifest', 'npm', 'pkg'),
    kind: 'wasm',
  },
]

export const PUBLIC_PACKAGE_NAMES = new Set(PUBLIC_PACKAGES.map((p) => p.name))
