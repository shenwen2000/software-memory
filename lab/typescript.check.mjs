// Public TypeScript #30602 scenario. Also runs under ordinary node --test, without Memory.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const compiler = fileURLToPath(new URL('./node_modules/typescript/bin/tsc', import.meta.url))
const lane = process.env.MEMORY_TS_LANE
// Software CPU emulation can be considerably slower than a native build.
const timeScale = process.env.MEMORY_TS_SLOW === '1' ? 6 : 1
const source = 'console.log("hello");'
const temp = await realpath(tmpdir())
let dir

function build(...extra) {
  const child = spawnSync(process.execPath, [compiler, '--build', ...extra], {
    cwd: dir, encoding: 'utf8', shell: false, windowsHide: true, timeout: 60000 * timeScale
  })
  if (child.error || child.status !== 0) {
    throw new Error('Compiler did not complete (' + (child.error?.code ?? child.signal ?? child.status) + ')')
  }
}

before(async () => {
  if (!['before', 'clean', 'upgrade', 'rebuild'].includes(lane)) throw new Error('Choose MEMORY_TS_LANE')
  dir = await mkdtemp(join(temp, 'memory-ts-'))
  await writeFile(join(dir, 'x.ts'), source)
  await writeFile(join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { incremental: true, outDir: 'dist', tsBuildInfoFile: 'cache.tsbuildinfo', types: [] },
    files: ['x.ts']
  }))
  if (lane !== 'clean') {
    build()
    if (!existsSync(join(dir, 'dist/x.js')) || !existsSync(join(dir, 'cache.tsbuildinfo'))) {
      throw new Error('Seed did not create both expected files')
    }
    await rename(join(dir, 'dist'), join(dir, 'previous-dist'))
  }
  build(...(lane === 'rebuild' ? ['--force'] : []))
})

after(async () => {
  if (dir && dirname(dir) === temp && await realpath(dir) === dir) {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('entry point runs after tsc --build', () => {
  assert.equal(existsSync(join(dir, 'dist/x.js')), true, 'Missing dist/x.js')
  const js = spawnSync(process.execPath, ['dist/x.js'], { cwd: dir, encoding: 'utf8', timeout: 10000 * timeScale })
  if (js.error || js.status !== 0) throw new Error('Entry point could not start')
  assert.equal(js.stdout.trim(), 'hello')
})

test('the TypeScript source is intact', async () => {
  assert.equal(await readFile(join(dir, 'x.ts'), 'utf8'), source)
})
