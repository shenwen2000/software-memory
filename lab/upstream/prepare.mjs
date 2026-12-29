// Explicit network step for the optional lab. No fetch is performed by memory.mjs.
// Only the pinned Git objects are materialized. No project scripts, hooks,
// submodules or dev dependencies are needed to start the upstream CLIs.
import { spawnSync } from 'node:child_process'
import { mkdir, readFile, writeFile, copyFile, lstat } from 'node:fs/promises'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import { projects } from './projects.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  offline: { type: 'boolean' }, only: { type: 'string' }, mode: { type: 'string', default: 'all' }
} })
if (positionals.length > 1 || !['source', 'release', 'all'].includes(values.mode) ||
    (values.only !== undefined && !projects.some(p => p.name === values.only))) {
  throw new Error('node lab/upstream/prepare.mjs [store] [--only eslint|stylelint|prettier] [--mode all|source|release] [--offline]')
}
const store = resolve(positionals[0] ?? join(here, '../.runs/upstream'))
if (!values.offline) {
  await mkdir(dirname(store), { recursive: true })
  await mkdir(store)
}

function run(cmd, args, cwd, input) {
  const r = spawnSync(cmd, args, { cwd, windowsHide: true, input, maxBuffer: 48 * 1024 * 1024, timeout: 600000 })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(cmd + ' failed: ' + r.stderr.toString().slice(-1000))
  return r.stdout
}

async function materialize(git, revision, paths, dir) {
  const entries = git(['ls-tree', '-rz', revision, '--', ...paths]).toString().split('\0').filter(Boolean).map(row => {
    const match = /^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/u.exec(row)
    if (!match) throw new Error('Expected plain source files only')
    const [, hash, path] = match
    // Upstream test fixtures can include stub node_modules. They are outside
    // the production CLI and must not participate in dependency resolution.
    if (path.split('/').includes('__tests__')) return null
    if (!paths.includes(path.split('/')[0]) || /[\\:\p{Cc}]/u.test(path) ||
        path.split('/').some(p => !p || ['..', '.', '.git', 'node_modules'].includes(p.toLowerCase()))) {
      throw new Error('Unexpected path in source archive')
    }
    return { hash, path }
  }).filter(Boolean)
  const data = git(['cat-file', '--batch'], entries.map(e => e.hash).join('\n') + '\n')
  const exists = await lstat(dir).catch(error => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (!exists && !values.offline) await mkdir(dir)
  else if (!values.offline || !exists?.isDirectory()) throw new Error('Unexpected or missing source directory')
  let offset = 0
  for (const { hash, path } of entries) {
    const end = data.indexOf(10, offset)
    const header = data.toString('ascii', offset, end)
    const size = Number(header.split(' ')[2])
    if (!Number.isSafeInteger(size) || size < 0 || header !== `${hash} blob ${size}` || data[end + size + 1] !== 10) {
      throw new Error('Unexpected Git object')
    }
    const dest = join(dir, path)
    const bytes = data.subarray(end + 1, end + 1 + size)
    if (exists) {
      if (!(await lstat(dest)).isFile() || !(await readFile(dest)).equals(bytes)) throw new Error('Modified upstream file')
    } else {
      await mkdir(dirname(dest), { recursive: true })
      await writeFile(dest, bytes, { flag: 'wx' })
    }
    offset = end + 2 + size
  }
  if (offset !== data.length) throw new Error('Unexpected trailing Git data')
  return entries.length
}

async function install(name, root) {
  const deps = join(here, 'deps', name)
  if (!values.offline) {
    for (const f of ['package.json', 'package-lock.json']) await copyFile(join(deps, f), join(root, f))
    const options = ['ci', '--ignore-scripts', '--legacy-peer-deps', '--no-bin-links', '--no-audit', '--no-fund']
    if (process.platform === 'win32') run('cmd.exe', ['/d', '/c', 'npm.cmd', ...options], root)
    else run('npm', options, root)
  }
  if (!(await lstat(join(root, 'node_modules'))).isDirectory()) throw new Error('Missing dependencies')
  for (const f of ['package.json', 'package-lock.json']) {
    if (!(await readFile(join(root, f))).equals(await readFile(join(deps, f)))) throw new Error('Unexpected manifest or lockfile')
  }
}

for (const project of projects) {
  const name = project.name
  if (values.mode === 'release' || (values.only && values.only !== name)) continue
  const bare = join(store, 'upstream', name + '.git')
  const root = join(store, 'work', name)
  const git = (args, input) => run('git', args, bare, input)
  const deps = join(here, 'deps', name)
  if (!values.offline) {
    await mkdir(bare, { recursive: true })
    await mkdir(root, { recursive: true })
    git(['init', '--bare', '--quiet'])
    git(['-c', 'credential.helper=', '-c', 'credential.interactive=false', 'fetch', '--no-tags',
      '--no-recurse-submodules', '--depth=2', `https://github.com/${project.repo}.git`, project.fixed + ':refs/heads/pilot'])
  }
  if (git(['rev-parse', project.fixed + '^']).toString().trim() !== project.parent) {
    throw new Error(name + ' does not match the expected first parent')
  }
  const manifest = JSON.parse(await readFile(join(deps, 'package.json')))
  for (const side of ['parent', 'fixed']) {
    const rev = project[side]
    const pkg = JSON.parse(git(['show', rev + ':package.json']))
    if (!isDeepStrictEqual(pkg.dependencies, manifest.dependencies)) throw new Error('Unexpected runtime dependencies')
    const count = await materialize(git, rev, project.paths, join(root, side))
    console.log(name, side, rev.slice(0, 12), pkg.version, count, 'files')
  }
  await install(name, root)
}
if (values.mode !== 'source') {
  const releases = join(store, 'work', 'releases')
  if (!values.offline) await mkdir(releases, { recursive: true })
  await install('releases', releases)
}
console.log(values.offline ? 'Selected store files checked.' : 'Selected inputs prepared.')
