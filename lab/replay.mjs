// Deliberately separate from the read-only verifier. No commands or paths come from a receipt.
import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { saveReceipt } from '../src/evidence.mjs'

const base = dirname(fileURLToPath(import.meta.url))
const cache = join(base, '.cache')
const packages = new Map([['11.2.0', 'npm-baseline'], ['11.3.0', 'npm-first'], ['11.9.0', 'npm-later']])
const original = '11.2.0'
const candidates = ['11.3.0', '11.9.0']
const windows = process.platform === 'win32'
const other = windows ? 'linux' : 'win32'
const cross = ['--os=' + other, '--cpu=x64', '--libc=glibc']
const hostPackage = windows ? 'rollup-win32-x64-msvc' : 'rollup-linux-x64-gnu'
const hostKey = 'node_modules/@rollup/' + hostPackage
const manifest = '{"name":"lock-path-demo","private":true,"version":"1.0.0","devDependencies":{"rollup":"4.34.8"}}'
const encoding = 'utf8'

function run(entry, args, cwd, home) {
  const env = { HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    TMP: home, TEMP: home, TMPDIR: home, NO_COLOR: '1' }
  for (const k of ['PATH', 'SystemRoot', 'COMSPEC', 'PATHEXT', 'WINDIR']) {
    if (process.env[k]) env[k] = process.env[k]
  }
  return spawnSync(process.execPath, [entry, ...args], {
    cwd, env, encoding, windowsHide: true, shell: false, timeout: 90000,
    maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe']
  })
}

function npm(version, cwd, home, args, download = false) {
  const cli = join(base, 'node_modules', packages.get(version), 'bin', 'npm-cli.js')
  const r = run(cli, [...args, '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier',
    '--userconfig=' + join(base, 'empty.npmrc'), '--globalconfig=' + join(home, 'global.npmrc'),
    '--cache=' + cache, '--registry=https://registry.npmjs.org/', '--loglevel=error',
    '--fetch-timeout=25000', '--fetch-retries=1', download ? '--prefer-offline' : '--offline'], cwd, home)
  if (r.status !== 0 || r.error) {
    const code = r.error?.code ?? r.stderr?.match(/npm error code ([A-Z0-9_]+)/)?.[1] ?? 'NPM_FAILED'
    throw new Error(`npm ${version} ${args[0]}: ${code}`)
  }
}

async function workspace(fn) {
  const parent = join(base, '.runs')
  await mkdir(parent, { recursive: true })
  const root = await realpath(parent)
  const work = await mkdtemp(join(root, 'scratch-'))
  try {
    const home = join(work, 'home')
    await mkdir(home)
    await writeFile(join(home, 'global.npmrc'), '')
    return await fn(work, home)
  } finally {
    // npm ci and cleanup only operate on newly allocated scratch directories.
    if (dirname(work) !== root || await realpath(work) !== work) throw new Error('Scratch directory changed')
    await rm(work, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function project(work, name) {
  const dir = join(work, name)
  await mkdir(dir)
  await writeFile(join(dir, 'package.json'), manifest)
  return dir
}

async function prime() {
  await workspace(async (work, home) => {
    for (const [name, flags] of [['native', []], ['cross', cross]]) {
      const dir = await project(work, name)
      npm(original, dir, home, ['install', ...flags], true)
      npm(original, dir, home, ['view', 'rollup@4.34.8', 'version'], true)
    }
  })
  console.log('Cache populated. Replay is offline.')
}

async function inspect(dir) {
  const lock = JSON.parse(await readFile(join(dir, 'package-lock.json'), encoding))
  const rollup = lock.packages['node_modules/rollup']
  if (rollup?.version !== '4.34.8') throw new Error('Unexpected Rollup version')
  return {
    platformEntries: Object.keys(lock.packages).filter(k => k.startsWith('node_modules/@rollup/')).length,
    hasHostPackage: Object.hasOwn(lock.packages, hostKey)
  }
}

async function measure(lane, version) {
  const report = {
    source: 'npm/cli#7961 · rollup@4.34.8',
    runtime: `node ${process.versions.node} · ${other}-x64 flags → ${process.platform}-x64`,
    tests: [], metrics: {}
  }
  const test = 'rollup --version'
  const guard = 'package.json unchanged'
  const upgraded = lane === 'upgrade' || lane === 'rebuild'
  const seed = lane === 'clean' ? version : original
  try {
    await workspace(async (work, home) => {
      const producer = await project(work, 'producer')
      const consumer = join(work, 'consumer')
      await mkdir(consumer)
      const lock = join(producer, 'package-lock.json')
      const install = v => npm(v, producer, home, ['install', ...cross])
      install(seed)
      await rename(lock, join(work, 'initial.json'))
      install(seed)
      if (upgraded) {
        const initial = await inspect(producer)
        report.metrics.entriesBefore = initial.platformEntries
        if (initial.platformEntries !== 1 || initial.hasHostPackage) {
          throw new Error('Unable to recreate the broken lock')
        }
        if (lane === 'rebuild') await rename(lock, join(work, 'damaged.json'))
        install(version)
      }
      Object.assign(report.metrics, await inspect(producer), { installExit: 0 })
      const intact = (await readFile(join(producer, 'package.json'), encoding)) === manifest
      report.tests.push(intact ? {name: guard, status: 'pass'} :
        {name: guard, status: 'fail', signature: 'manifest-changed'})
      if (!intact) throw new Error('Unexpected manifest change')
      for (const name of ['package.json', 'package-lock.json']) {
        await copyFile(join(producer, name), join(consumer, name))
      }
      npm(version, consumer, home, ['ci'])
      report.metrics.ciExit = 0
      const r = run(join(consumer, 'node_modules', 'rollup', 'dist', 'bin', 'rollup'), ['--version'], consumer, home)
      if (r.error || r.status === null) throw new Error('Rollup process could not run')
      report.metrics.launchExit = r.status
      if (r.status === 0 && r.stdout.trim() === 'rollup v4.34.8' && report.metrics.hasHostPackage) {
        report.tests.push({ name: test, status: 'pass' })
      } else if (r.status === 1 && !report.metrics.hasHostPackage &&
                 r.stderr.includes('Error: Cannot find module @rollup/' + hostPackage + '.')) {
        report.tests.push({ name: test, status: 'fail', signature: 'missing-' + hostPackage })
      } else {
        throw new Error('Unexpected launch result')
      }
    })
  } catch (error) {
    // Do not save paths or the child process log. A setup error never counts as a reproduction.
    const reason = /^npm [0-9.]+ (install|ci): [A-Z0-9_]+$/.test(error.message) ? error.message : 'lab-inconclusive'
    console.error(`${lane} ${version}: ${error.message}`)
    // Never erase an observed manifest regression when the consumer is skipped.
    const observedGuard = report.tests.find(t => t.name === guard)
    if (observedGuard?.status === 'fail') {
      report.tests = [observedGuard, { name: test, status: 'error', reason: 'manifest-changed' }]
    } else {
      report.tests = [guard, test].map(name => ({ name, status: 'error', reason }))
    }
  }
  return { lane, version, ...(upgraded ? { from: original } : {}), report }
}

async function main() {
  const { values } = parseArgs({ options: {
    prepare: { type: 'boolean' }, rounds: { type: 'string', default: '1' }, out: { type: 'string' }
  } })
  if (process.arch !== 'x64' || (!windows && !(process.platform === 'linux' && process.report.getReport().header.glibcVersionRuntime))) {
    throw new Error('Live lab requires Windows x64 or Linux x64 with glibc. The recorded demo works on other hosts.')
  }
  for (const [version, name] of packages) {
    const meta = await readFile(join(base, 'node_modules', name, 'package.json'), encoding).catch(() => null)
    if (!meta || JSON.parse(meta).version !== version) throw new Error('Run npm ci --prefix lab --ignore-scripts --no-bin-links first.')
  }
  if (values.prepare) return prime()
  if (!/^(?:[1-9]|10)$/.test(values.rounds)) throw new Error('--rounds must be 1–10')
  const root = resolve(values.out || join(base, '.runs', 'results-' + Date.now()))
  await mkdir(dirname(root), { recursive: true })
  await mkdir(root)
  console.log('Offline npm lab · results in ' + root)
  for (let round = 1; round <= Number(values.rounds); round++) {
    const before = await measure('before', original)
    if (!before.report.tests.some(t => t.name === 'rollup --version' && t.status === 'fail')) {
      throw new Error('Baseline did not reproduce. Check the platform or run node lab/replay.mjs --prepare.')
    }
    for (const version of round % 2 ? candidates : [...candidates].reverse()) {
      const dir = join(root, 'npm-' + version)
      await saveReceipt(dir, { ...before, round })
      for (const lane of ['clean', 'upgrade', 'rebuild']) {
        const observation = await measure(lane, version)
        await saveReceipt(dir, { ...observation, round })
        const test = observation.report.tests.find(t => t.name === 'rollup --version')
        console.log(`Round ${round}  npm ${version}  ${lane.padEnd(8)}  ${test.status}  entries=${observation.report.metrics.platformEntries ?? '?'}`)
        if (test.status === 'error') process.exitCode = 2
      }
    }
  }
  console.log('Capture complete. Verify each directory separately or run memory history on this result folder.')
}

main().catch(error => { console.error(error.message); process.exitCode = 2 })
