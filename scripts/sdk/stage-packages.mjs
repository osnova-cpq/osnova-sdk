#!/usr/bin/env node
// Assembles publish-ready npm packages into build/npm/<package>/ without modifying
// repo package.json main/types/exports (so workspace apps continue importing ./src/*).
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { PUBLIC_PACKAGES, REPO_ROOT, SDK_LICENSE, SDK_NODE_ENGINE, SDK_SCOPE, STAGING_ROOT } from './public-packages.mjs'

function rewriteDtsRelativeImports(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      rewriteDtsRelativeImports(full)
    } else if (entry.isFile() && entry.name.endsWith('.d.ts')) {
      const src = readFileSync(full, 'utf8')
      const rewritten = src.replace(/(from\s+['"])(\.\.?\/[^'"]+)(['"])/g, (m, pre, spec, post) => {
        if (/\.(js|cjs|mjs|json)$/.test(spec)) return m
        return `${pre}${spec}.js${post}`
      })
      if (rewritten !== src) writeFileSync(full, rewritten)
    }
  }
}

/**
 * The client's declarations name the types of api-types, which the client may not depend on (no runtime dependencies) and an app
 * that installs it alone does not have: the types would silently be `any`. So the package carries its own copy of the generated
 * types (one file of declarations only) and its .d.ts files import that. validate.d.ts keeps the real package: ./validate needs
 * api-types at run time too. The brands are string literals, so values pass between the two copies.
 */
function bundleApiTypes(dist) {
  const types = join(dist, 'generated', 'api-types.d.ts')
  mkdirSync(dirname(types), { recursive: true })
  cpSync(join(REPO_ROOT, 'packages', 'api-types', 'src', 'generated', 'types.ts'), types)
  const specifier = new RegExp(`(from\\s+|import\\()(['"])${SDK_SCOPE}/api-types\\2`, 'g')
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.d.ts') || entry.name === 'validate.d.ts') continue
    const file = join(entry.parentPath, entry.name)
    const path = relative(dirname(file), types).split(sep).join('/').replace(/\.d\.ts$/, '.js')
    const local = path.startsWith('.') ? path : `./${path}`
    const src = readFileSync(file, 'utf8')
    const rewritten = src.replace(specifier, (_, pre, quote) => `${pre}${quote}${local}${quote}`)
    if (rewritten !== src) writeFileSync(file, rewritten)
  }
}

/** The version a public package of this scope is staged at: its own package.json, so an internal range never drifts from it. */
function stagedVersion(name) {
  const pkg = PUBLIC_PACKAGES.find((p) => p.name === name && p.kind !== 'wasm')
  if (!pkg) throw new Error(`${name} is not a staged public package`)
  return JSON.parse(readFileSync(join(REPO_ROOT, pkg.dir, 'package.json'), 'utf8')).version
}

/** Workspace ranges (`*`) of a sibling package become `^<its staged version>`; explicit ranges (peers such as `^1.0.0`) stay. */
function rewriteInternalDeps(deps) {
  if (!deps) return undefined
  const out = {}
  for (const [k, v] of Object.entries(deps)) {
    out[k] = k.startsWith(`${SDK_SCOPE}/`) && v === '*' ? `^${stagedVersion(k)}` : v
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function stageTsOrCliPackage(pkg) {
  const pkgRoot = join(REPO_ROOT, pkg.dir)
  const stage = pkg.stageDir
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(join(stage, 'dist'), { recursive: true })

  // 1. Emit .d.ts declarations via tsc --emitDeclarationOnly and normalize relative .js extensions for NodeNext
  execFileSync('npx', ['tsc', '-p', 'tsconfig.build.json', '--outDir', join(stage, 'dist')], {
    cwd: pkgRoot,
    stdio: 'inherit',
  })
  rewriteDtsRelativeImports(join(stage, 'dist'))
  if (pkg.key === 'client') bundleApiTypes(join(stage, 'dist'))

  // 2. Bundle ESM .js entries via esbuild (keeping external packages external)
  const esbuildBin = join(REPO_ROOT, 'node_modules', '.bin', 'esbuild')
  const esbuildCmd = existsSync(esbuildBin) ? esbuildBin : 'npx'
  const runEsbuild = (args) => {
    const fullArgs = esbuildCmd === 'npx' ? ['esbuild', ...args] : args
    execFileSync(esbuildCmd, fullArgs, { cwd: pkgRoot, stdio: 'inherit' })
  }

  if (pkg.key === 'api-types') {
    runEsbuild([
      'src/index.ts',
      '--bundle',
      '--platform=node',
      '--format=esm',
      '--target=es2022',
      '--external:./generated/validators.cjs',
      '--external:ajv',
      `--outfile=${join(stage, 'dist', 'index.js')}`,
    ])
  } else if (pkg.key === 'client') {
    runEsbuild([
      'src/index.ts',
      '--bundle',
      '--platform=neutral',
      '--format=esm',
      '--target=es2022',
      `--external:${SDK_SCOPE}/api-types`,
      `--outfile=${join(stage, 'dist', 'index.js')}`,
    ])
    runEsbuild([
      'src/validate.ts',
      '--bundle',
      '--platform=neutral',
      '--format=esm',
      '--target=es2022',
      `--external:${SDK_SCOPE}/api-types`,
      `--outfile=${join(stage, 'dist', 'validate.js')}`,
    ])
    runEsbuild([
      'src/locales/uk.ts',
      '--bundle',
      '--platform=neutral',
      '--format=esm',
      '--target=es2022',
      `--outfile=${join(stage, 'dist', 'locales', 'uk.js')}`,
    ])
    runEsbuild([
      'src/format.ts',
      '--bundle',
      '--platform=neutral',
      '--format=esm',
      '--target=es2022',
      `--outfile=${join(stage, 'dist', 'format.js')}`,
    ])
    runEsbuild([
      'src/dates.ts',
      '--bundle',
      '--platform=neutral',
      '--format=esm',
      '--target=es2022',
      `--outfile=${join(stage, 'dist', 'dates.js')}`,
    ])
    runEsbuild([
      'src/link.ts',
      '--bundle',
      '--platform=neutral',
      '--format=esm',
      '--target=es2022',
      `--outfile=${join(stage, 'dist', 'link.js')}`,
    ])
    runEsbuild([
      'src/quoteRequest.ts',
      '--bundle',
      '--platform=neutral',
      '--format=esm',
      '--target=es2022',
      `--external:${SDK_SCOPE}/api-types`,
      `--outfile=${join(stage, 'dist', 'quote-request.js')}`,
    ])
    runEsbuild([
      'src/quotes.ts',
      '--bundle',
      '--platform=neutral',
      '--format=esm',
      '--target=es2022',
      `--external:${SDK_SCOPE}/api-types`,
      `--outfile=${join(stage, 'dist', 'quotes.js')}`,
    ])
    runEsbuild([
      'src/resolve.ts',
      '--bundle',
      '--platform=neutral',
      '--format=esm',
      '--target=es2022',
      `--external:${SDK_SCOPE}/api-types`,
      `--outfile=${join(stage, 'dist', 'resolve.js')}`,
    ])
  } else if (pkg.key === 'client-react') {
    runEsbuild([
      'src/index.ts',
      '--bundle',
      '--platform=browser',
      '--format=esm',
      '--target=es2022',
      '--external:react',
      '--external:react-dom',
      `--external:${SDK_SCOPE}/client`,
      `--external:${SDK_SCOPE}/api-types`,
      `--outfile=${join(stage, 'dist', 'index.js')}`,
    ])
  } else if (pkg.key === 'configurator') {
    // the element is a script-tag product: its own build (scripts/build.mjs) writes the ESM file, the classic-script file and the
    // picture resolver's file with its Wasm; every file of it ships as it is, side by side: the script loads the others from its own directory
    execFileSync('node', ['scripts/build.mjs'], { cwd: pkgRoot, stdio: 'inherit' })
    const built = join(pkgRoot, 'dist')
    cpSync(join(built, 'osnova-configurator.js'), join(stage, 'dist', 'index.js'))
    // the classic file is a plain script that defines the element and exports nothing; the stub gives the subpath a type entry
    writeFileSync(join(stage, 'dist', 'osnova-configurator.classic.d.ts'), '// A classic script: it defines <osnova-configurator> and exports nothing.\nexport {}\n')
    // read from the build, never listed here: configurator 1.2.0 went out without the files added after the list was written
    for (const f of readdirSync(built, { withFileTypes: true })) {
      if (f.isFile() && /\.(js|wasm)$/.test(f.name) && f.name !== 'osnova-configurator.js') cpSync(join(built, f.name), join(stage, 'dist', f.name))
    }
    // the drawing engine's Wasm holds the glyphs of a font under the OFL, whose text goes with it
    cpSync(join(REPO_ROOT, 'packages/drawing/npm/pkg/LICENSE-FONT.txt'), join(stage, 'dist', 'LICENSE-FONT.txt'))
  } else if (pkg.key === 'cli') {
    runEsbuild([
      'src/index.ts',
      '--bundle',
      '--platform=node',
      '--format=esm',
      '--target=es2022',
      `--external:${SDK_SCOPE}/api-types`,
      `--external:${SDK_SCOPE}/client`,
      `--outfile=${join(stage, 'dist', 'index.js')}`,
    ])
    cpSync(join(pkgRoot, 'bin'), join(stage, 'bin'), { recursive: true })
  }

  // 3. Copy extra files/dirs (e.g. validators.cjs, schemas, openapi)
  for (const extra of pkg.extraDistFiles ?? []) {
    const destPath = join(stage, extra.dest)
    mkdirSync(dirname(destPath), { recursive: true })
    cpSync(join(pkgRoot, extra.src), destPath)
  }
  for (const dir of pkg.extraDirs ?? []) {
    cpSync(join(pkgRoot, dir), join(stage, dir), {
      recursive: true,
      filter: (src) => !src.endsWith('oasdiff-severity.txt'),
    })
  }

  // 4. Copy README.md, LICENSE, NOTICE, CHANGELOG.md, SECURITY.md
  cpSync(join(pkgRoot, 'README.md'), join(stage, 'README.md'))
  for (const rootDoc of ['LICENSE', 'NOTICE', 'CHANGELOG.md', 'SECURITY.md']) {
    cpSync(join(REPO_ROOT, rootDoc), join(stage, rootDoc))
  }

  // 5. Generate clean package.json pointing to dist/ with versioned deps and no devDependencies/scripts
  const srcPkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'))
  const stagedPkg = {
    name: pkg.name,
    version: srcPkg.version,
    description: srcPkg.description,
    license: SDK_LICENSE,
    private: false,
    type: 'module',
    main: './dist/index.js',
    types: './dist/index.d.ts',
    exports: pkg.exports,
    ...(pkg.bin ? { bin: pkg.bin } : {}),
    sideEffects: srcPkg.sideEffects ?? false,
    engines: { node: SDK_NODE_ENGINE },
    repository: srcPkg.repository,
    homepage: srcPkg.homepage,
    bugs: srcPkg.bugs,
    keywords: srcPkg.keywords,
    ...(rewriteInternalDeps(srcPkg.peerDependencies) ? { peerDependencies: rewriteInternalDeps(srcPkg.peerDependencies) } : {}),
    ...(srcPkg.peerDependenciesMeta ? { peerDependenciesMeta: srcPkg.peerDependenciesMeta } : {}),
    ...(rewriteInternalDeps(srcPkg.dependencies) ? { dependencies: rewriteInternalDeps(srcPkg.dependencies) } : {}),
    files: [
      ...(pkg.bin ? ['bin'] : []),
      'dist',
      ...(pkg.extraDirs ?? []),
      'README.md',
      'LICENSE',
      'NOTICE',
      'CHANGELOG.md',
      'SECURITY.md',
    ],
  }
  writeFileSync(join(stage, 'package.json'), JSON.stringify(stagedPkg, null, 2) + '\n')
  console.log(`Staged ${pkg.name}@${stagedPkg.version} -> ${stage}`)
}

mkdirSync(STAGING_ROOT, { recursive: true })
for (const pkg of PUBLIC_PACKAGES) {
  if (pkg.kind === 'wasm') {
    // wasm packages are staged by their own npm/build.sh + finish-package.mjs (visual-manifest)
    if (existsSync(pkg.stageDir)) {
      console.log(`Using existing wasm staging for ${pkg.name} -> ${pkg.stageDir}`)
    } else {
      console.log(`Note: ${pkg.name} staging dir not built yet; run the package's npm/build.sh`)
    }
    continue
  }
  stageTsOrCliPackage(pkg)
}
